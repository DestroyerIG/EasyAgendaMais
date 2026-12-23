import { prisma } from '../../config/prisma.js';
import logger from '../../utils/logger.js';
import { ConflictError } from '../../utils/errors.js';
import { todayInTimezone } from '../../utils/businessDate.js';
import { somarDias } from '../reports/periodo.js';
import { getBusinessScheduleSettings } from '../../services/scheduleSettingsService.js';
import { notificationsService } from '../notifications/notifications.service.js';
import { filaEnvios } from '../whatsappFila/fila.service.js';
import { emailDoPagador } from '../recebimentos/cobrancas.service.js';
import { conexaoService } from '../recebimentos/conexao.service.js';
import { gatewayDe } from '../recebimentos/gateways/porId.js';
import { GatewayIndisponivel, GatewayRecusou, GatewayTokenInvalido } from '../recebimentos/gateways/tipos.js';
import type { GatewayId, PagamentoGateway } from '../recebimentos/recebimentos.types.js';
import { clubeRepository as repo } from './clube.repository.js';
import { aplicarPagamento, clubeService, gerarPix } from './clube.service.js';

// Clube no cartão com renovação automática, pela assinatura do Mercado Pago do salão.
// O aviso só diz onde olhar: a prova é a consulta com o token do salão. Vale o primeiro pagamento
// aprovado de cada competência (cartão, Pix de plano B ou confirmação à mão); o que chegar depois
// é estornado, uma vez só, mesmo que o aviso se repita.

type Token = { gateway: GatewayId; accessToken: string };
export type ResultadoPagamento = 'pago' | 'repetido' | 'estornado' | 'estorno_pendente' | 'ignorado';

// Prazo do Pix de plano B.
const PRAZO_PIX_PLANO_B_MS = 7 * 24 * 60 * 60 * 1000;
// Contrato no cartão encerrado: a rotina ainda confere a assinatura por estes dias (pagamento tardio é estornado).
const DIAS_CONFERE_ENCERRADO = 40;

/**
 * Último vencimento que já conta como não pago no cartão: o Mercado Pago cobra no dia do vencimento e pode
 * tentar de novo no dia seguinte. O Pix de plano B e o atraso só vêm depois desses dois dias.
 */
export const vencidasNoCartaoAte = (hoje: string) => somarDias(hoje, -2);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREFIXO_ASSINATURA = 'clube:';
const VIGENTES = ['aguardando_pagamento', 'ativo', 'em_atraso'];
const COM_NOMES = { oferta: { select: { nome: true } }, client: { select: { name: true } } } as const;

export const MSG_CARTAO_INDISPONIVEL = 'O pagamento no cartão não está disponível agora. Escolha o Pix.';
export const MSG_CONECTE_MERCADO_PAGO = 'Conecte o Mercado Pago em Recebimentos para cobrar no cartão';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Volta da página do Mercado Pago para a página do clube. */
export const voltaDoCartao = (slug: string, ofertaId: string) =>
  `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}/agendar/${slug}/clube/${ofertaId}?cartao=voltou`;

/** Referência da assinatura de um contrato. */
export const referenciaAssinatura = (contratoId: string) => `${PREFIXO_ASSINATURA}${contratoId}`;
/** Referência do Pix de plano B de uma cobrança. */
export const referenciaPixClube = (cobrancaId: string) => `clube-pix:${cobrancaId}`;

function contratoDaReferencia(referencia: string | null): string | null {
  if (!referencia?.startsWith(PREFIXO_ASSINATURA)) return null;
  const id = referencia.slice(PREFIXO_ASSINATURA.length);
  return UUID.test(id) ? id : null;
}

async function hojeDo(businessId: string): Promise<string> {
  const { timezone } = await getBusinessScheduleSettings(businessId);
  return todayInTimezone(timezone);
}

/** Token do Mercado Pago do salão; sem conexão ativa, null. */
export async function tokenMercadoPago(businessId: string): Promise<Token | null> {
  const t = await conexaoService.tokenAtivo(businessId);
  return t && t.gateway === 'mercadopago' ? t : null;
}

/** Chamada ao Mercado Pago: acesso revogado põe a conexão em "precisa reconectar"; o erro segue para quem chamou. */
export async function noMercadoPago<T>(businessId: string, token: Token, chamada: () => Promise<T>): Promise<T> {
  try {
    return await chamada();
  } catch (e) {
    if (e instanceof GatewayTokenInvalido && (await conexaoService.acessoRevogado(businessId, token.gateway, token.accessToken))) {
      await conexaoService.marcarReconectar(businessId, e.message);
    }
    throw e;
  }
}

const mp = (token: Token) => gatewayDe(token.gateway);

async function avisarDona(businessId: string, title: string, description: string, type: 'clube_estorno' | 'clube_cartao') {
  await notificationsService.notify(businessId, { type, title, description, link: '/clube/assinantes' })
    .catch((err) => logger.warn({ err, businessId }, 'Clube: aviso à dona não criado'));
}

/**
 * Estorna um pagamento cujo pedido já está gravado em clube_estornos. Sem confirmação do Mercado Pago, o pedido
 * fica como está e a rotina tenta de novo (o Mercado Pago não estorna duas vezes: a chave de idempotência é a mesma).
 */
async function estornar(
  businessId: string, contrato: { id: string; client: { name: string }; oferta: { nome: string } }, pagamentoId: string, valor: number,
): Promise<boolean> {
  try {
    const token = await tokenMercadoPago(businessId);
    if (!token) throw new GatewayTokenInvalido();
    await noMercadoPago(businessId, token, () => mp(token).estornar(token.accessToken, pagamentoId));
  } catch (err) {
    logger.warn({ err, businessId, contratoId: contrato.id }, 'Clube: estorno não confirmado; a rotina tenta de novo');
    return false;
  }
  await prisma.clubeEstorno.updateMany({ where: { pagamentoGatewayId: pagamentoId, status: 'pedido' }, data: { status: 'feito' } });
  logger.info({ businessId, contratoId: contrato.id }, 'Clube: pagamento em dobro estornado');
  await avisarDona(
    businessId, 'Pagamento em dobro estornado',
    `${contrato.client.name} · ${contrato.oferta.nome} — o mês já estava pago; ${brl(valor)} devolvidos no Mercado Pago`,
    'clube_estorno',
  );
  return true;
}

async function cancelarPixAberto(businessId: string, ordemId: string) {
  try {
    const token = await tokenMercadoPago(businessId);
    if (!token) return;
    await noMercadoPago(businessId, token, () => mp(token).cancelarPixOnline(token.accessToken, ordemId));
  } catch (err) {
    // Se for pago mesmo assim, o pagamento chega aqui e é estornado.
    logger.warn({ err, businessId }, 'Clube: Pix de plano B não cancelado');
  }
}

type CobrancaVencida = Awaited<ReturnType<typeof repo.cobrancasCartaoVencidas>>[number];

const textoPixPlanoB = (nome: string, oferta: string, pix: string) =>
  `Olá, ${nome.split(' ')[0]}! Não conseguimos cobrar seu cartão para o clube ${oferta}. `
  + `Pague por este Pix para continuar usando:\n\n${pix}`;

/**
 * Cartão não pagou até o vencimento: um Pix, uma vez só, pelo WhatsApp. Pelo Mercado Pago, que confirma sozinho;
 * sem ele (ou se recusar), pela chave Pix do salão, que a dona confirma à mão.
 */
async function enviarPixPlanoB(businessId: string, b: CobrancaVencida): Promise<boolean> {
  const valor = Number(b.valor);
  const { client, oferta } = b.contrato;
  let pix: { idExterno: string | null; codigo: string } | null = null;
  const token = await tokenMercadoPago(businessId);
  if (token) {
    try {
      const r = await noMercadoPago(businessId, token, () => mp(token).criarPix(token.accessToken, {
        cobrancaId: referenciaPixClube(b.id), valor, descricao: oferta.nome,
        venceEm: new Date(Date.now() + PRAZO_PIX_PLANO_B_MS), pagadorEmail: client.email || emailDoPagador('clube', b.id),
      }));
      pix = { idExterno: r.idExterno, codigo: r.codigoPix };
    } catch (err) {
      logger.warn({ err, businessId, cobrancaId: b.id }, 'Clube: Pix de plano B não criado no Mercado Pago; vai pela chave do salão');
    }
  }
  if (!pix) {
    const negocio = await repo.negocioParaPix(businessId);
    const codigo = negocio ? gerarPix(negocio, valor, oferta.nome) : null;
    if (!codigo) return false;
    pix = { idExterno: null, codigo };
  }
  const u = await prisma.clubeCobranca.updateMany({
    where: { id: b.id, status: 'pendente', pixGatewayId: null, pixCopiaCola: null },
    data: { pixGatewayId: pix.idExterno, pixCopiaCola: pix.codigo },
  });
  if (u.count !== 1) {
    // Outra rodada já mandou, ou a cobrança foi paga: o Pix criado agora sobra.
    if (pix.idExterno) await cancelarPixAberto(businessId, pix.idExterno);
    return false;
  }
  try {
    await filaEnvios.enfileirar([{
      businessId, clientId: b.contrato.clientId, phone: client.phone, origin: 'clube',
      body: textoPixPlanoB(client.name, oferta.nome, pix.codigo),
    }]);
    await prisma.clubeCobranca.update({ where: { id: b.id }, data: { enviadoEm: new Date() } });
  } catch (err) {
    logger.warn({ err, cobrancaId: b.id }, 'Clube: Pix de plano B não entrou na fila do WhatsApp');
  }
  return true;
}

/** Confere no Mercado Pago o que pode ter sido pago sem aviso: cobranças da assinatura e o Pix de plano B. */
async function conferirContrato(
  businessId: string,
  token: Token,
  c: { id: string; assinaturaGatewayId: string | null; cobrancas: { id: string; pixGatewayId: string | null }[] },
) {
  if (c.assinaturaGatewayId) {
    const assinaturaId = c.assinaturaGatewayId;
    const lista = await noMercadoPago(businessId, token, () => mp(token).listarCobrancasAssinatura(token.accessToken, assinaturaId));
    for (const cob of lista) {
      if (cob.pagamento?.status !== 'approved') continue;
      await clubeCartaoService.registrarPagamento(businessId, c.id, {
        pagamentoId: cob.pagamento.id, valor: cob.pagamento.valor, forma: 'cartao_automatico',
      });
    }
  }
  for (const cob of c.cobrancas) if (cob.pixGatewayId) await clubeCartaoService.conferirPixPlanoB(businessId, cob.id);
}

/** Contrato da assinatura: pelo id gravado; se o aviso chegou antes, pela referência da assinatura. */
async function contratoDaAssinatura(businessId: string, token: Token, assinaturaId: string) {
  const gravado = await prisma.clubeContrato.findFirst({ where: { assinaturaGatewayId: assinaturaId, businessId }, include: COM_NOMES });
  if (gravado) return gravado;
  const a = await noMercadoPago(businessId, token, () => mp(token).consultarAssinatura(token.accessToken, assinaturaId));
  const id = contratoDaReferencia(a?.referencia ?? null);
  if (!id) return null;
  return prisma.clubeContrato.findFirst({ where: { id, businessId }, include: COM_NOMES });
}

export const clubeCartaoService = {
  /** Parte do cartão da rotina de hora em hora. Cada contrato falha sozinho, sem parar os outros. */
  async rotinaCartao(businessId: string, hoje: string): Promise<{ planoB: number }> {
    for (const c of await repo.assinaturasACancelar(businessId)) {
      if (c.assinaturaGatewayId) await clubeCartaoService.cancelarAssinatura(businessId, c.assinaturaGatewayId);
      if (c.assinaturaPendenteId) await clubeCartaoService.cancelarAssinatura(businessId, c.assinaturaPendenteId);
    }
    for (const e of await repo.estornosPedidos(businessId)) {
      const contrato = await prisma.clubeContrato.findFirst({ where: { id: e.contratoId, businessId }, include: COM_NOMES })
        ?? { id: e.contratoId, client: { name: 'Cliente' }, oferta: { nome: 'Clube' } };
      await estornar(businessId, contrato, e.pagamentoGatewayId, Number(e.valor));
    }
    const token = await tokenMercadoPago(businessId);
    if (token) {
      // Link do cartão que a cliente autorizou sem o aviso chegar, ou troca cuja assinatura antiga não cancelou.
      for (const c of await repo.assinaturasPendentes(businessId)) {
        if (!c.assinaturaPendenteId) continue;
        await clubeCartaoService.aoAvisoAssinatura(businessId, c.assinaturaPendenteId)
          .catch((err) => logger.warn({ err, businessId }, 'Clube: conferência da assinatura pendente falhou'));
      }
      const encerradosDesde = new Date(Date.now() - DIAS_CONFERE_ENCERRADO * 24 * 60 * 60 * 1000);
      for (const c of await repo.contratosCartaoAConferir(businessId, encerradosDesde)) {
        await conferirContrato(businessId, token, c)
          .catch((err) => logger.warn({ err, businessId, contratoId: c.id }, 'Clube: conferência do cartão falhou'));
      }
    }
    // Depois da conferência: o cartão que pagou agora não recebe Pix.
    let planoB = 0;
    for (const b of await repo.cobrancasCartaoVencidas(businessId, vencidasNoCartaoAte(hoje))) {
      try {
        if (await enviarPixPlanoB(businessId, b)) planoB++;
      } catch (err) {
        logger.warn({ err, businessId, cobrancaId: b.id }, 'Clube: Pix de plano B falhou');
      }
    }
    return { planoB };
  },

  /**
   * Cria a assinatura mensal no Mercado Pago do salão; a cliente cadastra o cartão no link devolvido.
   * Sem conexão, ou com o Mercado Pago recusando, 409 com o texto para a cliente.
   */
  async criarAssinatura(
    businessId: string,
    contratoId: string,
    d: { valor: number; descricao: string; email: string; voltaUrl: string; inicio?: Date },
  ): Promise<{ assinaturaId: string; checkoutUrl: string }> {
    const token = await tokenMercadoPago(businessId);
    if (!token) throw new ConflictError(MSG_CARTAO_INDISPONIVEL);
    try {
      const a = await noMercadoPago(businessId, token, () => mp(token).criarAssinatura(token.accessToken, {
        referencia: referenciaAssinatura(contratoId), valor: d.valor, descricao: d.descricao,
        pagadorEmail: d.email, voltaUrl: d.voltaUrl, ...(d.inicio ? { inicio: d.inicio } : {}),
      }));
      return { assinaturaId: a.idExterno, checkoutUrl: a.checkoutUrl };
    } catch (e) {
      if (e instanceof GatewayRecusou || e instanceof GatewayIndisponivel || e instanceof GatewayTokenInvalido) {
        logger.warn({ businessId, erro: e.name }, 'Clube: assinatura no cartão não criada');
        throw new ConflictError(MSG_CARTAO_INDISPONIVEL);
      }
      throw e;
    }
  },

  /** Cancela a assinatura no Mercado Pago. Nunca lança: false quando não deu, para tentar de novo depois. */
  async cancelarAssinatura(businessId: string, assinaturaId: string): Promise<boolean> {
    try {
      const token = await tokenMercadoPago(businessId);
      if (!token) return false;
      await noMercadoPago(businessId, token, () => mp(token).cancelarAssinatura(token.accessToken, assinaturaId));
      await prisma.clubeContrato.updateMany({ where: { assinaturaGatewayId: assinaturaId, businessId }, data: { assinaturaStatus: 'cancelled' } });
      await prisma.clubeContrato.updateMany({ where: { assinaturaPendenteId: assinaturaId, businessId }, data: { assinaturaPendenteId: null } });
      return true;
    } catch (err) {
      logger.warn({ err, businessId }, 'Clube: assinatura no cartão não cancelada');
      return false;
    }
  },

  /**
   * Pagamento aprovado e já conferido no Mercado Pago. Paga a cobrança pendente mais antiga do contrato;
   * sem cobrança pendente, o mês já estava pago: estorna. Repetições não têm efeito.
   */
  async registrarPagamento(
    businessId: string,
    contratoId: string,
    p: { pagamentoId: string; valor: number; forma: 'cartao_automatico' | 'pix' },
  ): Promise<ResultadoPagamento> {
    const hoje = await hojeDo(businessId);
    const r = await repo.transacao(async (tx) => {
      await repo.travarContrato(tx, contratoId);
      const contrato = await tx.clubeContrato.findFirst({ where: { id: contratoId, businessId }, include: COM_NOMES });
      if (!contrato) return { resultado: 'ignorado' as const };
      if (await tx.clubeCobranca.findFirst({ where: { pagamentoGatewayId: p.pagamentoId } })) return { resultado: 'repetido' as const };
      if (await tx.clubeEstorno.findUnique({ where: { pagamentoGatewayId: p.pagamentoId } })) return { resultado: 'repetido' as const };

      const pendente = await repo.pendenteDoContrato(tx, contratoId);
      if (pendente) {
        const u = await tx.clubeCobranca.updateMany({
          where: { id: pendente.id, status: 'pendente' },
          data: { status: 'paga', forma: p.forma, pagoEm: new Date(), pagamentoGatewayId: p.pagamentoId, motivoRecusa: null },
        });
        if (u.count === 1) {
          await aplicarPagamento(tx, contratoId, ymd(pendente.competencia), hoje);
          const pixAberto = p.forma === 'cartao_automatico' ? pendente.pixGatewayId : null;
          return { resultado: 'pago' as const, contrato, pixAberto };
        }
      }
      await tx.clubeEstorno.create({ data: { businessId, contratoId, pagamentoGatewayId: p.pagamentoId, valor: p.valor, status: 'pedido' } });
      return { resultado: 'estornar' as const, contrato };
    });

    if (r.resultado === 'estornar') {
      return (await estornar(businessId, r.contrato, p.pagamentoId, p.valor)) ? 'estornado' : 'estorno_pendente';
    }
    if (r.resultado === 'pago' && r.pixAberto) await cancelarPixAberto(businessId, r.pixAberto);
    return r.resultado;
  },

  /** Cartão recusado: o motivo fica na cobrança pendente mais antiga, para a dona ver. */
  async registrarRecusa(businessId: string, contratoId: string, motivo: string): Promise<void> {
    const pendente = await repo.pendenteDoContrato(prisma, contratoId);
    if (!pendente) return;
    await prisma.clubeCobranca.updateMany({
      where: { id: pendente.id, status: 'pendente' }, data: { motivoRecusa: motivo.slice(0, 120) },
    });
    logger.info({ businessId, contratoId }, 'Clube: cartão recusado');
  },

  /** Aviso de mudança na assinatura (autorizada, pausada, cancelada). */
  async aoAvisoAssinatura(businessId: string, assinaturaId: string): Promise<void> {
    const token = await tokenMercadoPago(businessId);
    if (!token) return;
    const a = await noMercadoPago(businessId, token, () => mp(token).consultarAssinatura(token.accessToken, assinaturaId));
    const contratoId = contratoDaReferencia(a?.referencia ?? null);
    if (!a || !contratoId) return;
    const c = await prisma.clubeContrato.findFirst({ where: { id: contratoId, businessId }, include: COM_NOMES });
    if (!c) return;

    if (a.status === 'authorized') {
      if (!VIGENTES.includes(c.status)) {
        // Contrato já encerrado: a assinatura nova não pode cobrar.
        await noMercadoPago(businessId, token, () => mp(token).cancelarAssinatura(token.accessToken, a.id));
        return;
      }
      // Troca de cartão: a antiga é cancelada antes. Se não der, o contrato fica nela e a nova fica pendente:
      // a rotina tenta de novo, e nada cobra em dobro sem estorno.
      const antiga = c.assinaturaGatewayId && c.assinaturaGatewayId !== a.id ? c.assinaturaGatewayId : null;
      if (antiga) {
        try {
          await noMercadoPago(businessId, token, () => mp(token).cancelarAssinatura(token.accessToken, antiga));
        } catch (err) {
          logger.warn({ err, businessId, contratoId: c.id }, 'Clube: troca de cartão espera o cancelamento da assinatura antiga');
          if (c.assinaturaPendenteId !== a.id) {
            await prisma.clubeContrato.update({ where: { id: c.id }, data: { assinaturaPendenteId: a.id } });
          }
          return;
        }
      }
      await prisma.clubeContrato.update({
        where: { id: c.id },
        data: {
          assinaturaGatewayId: a.id, assinaturaStatus: 'authorized', formaCobranca: 'cartao',
          assinaturaPendenteId: c.assinaturaPendenteId && c.assinaturaPendenteId !== a.id ? c.assinaturaPendenteId : null,
        },
      });
      return;
    }

    if (c.assinaturaGatewayId !== a.id) {
      // Link do cartão que a cliente não autorizou e foi cancelado: só esquece.
      if (a.id === c.assinaturaPendenteId && a.status === 'cancelled') {
        await prisma.clubeContrato.update({ where: { id: c.id }, data: { assinaturaPendenteId: null } });
      }
      // Avisos de uma assinatura antiga, já trocada, não mexem no contrato.
      return;
    }
    await prisma.clubeContrato.update({ where: { id: c.id }, data: { assinaturaStatus: a.status.slice(0, 16) } });
    if (a.status !== 'cancelled' || !VIGENTES.includes(c.status)) return;
    if (c.assinaturaPendenteId) {
      // A antiga foi cancelada numa troca de cartão que ficou pela metade: termina a troca em vez de encerrar.
      const pendenteId = c.assinaturaPendenteId;
      const p = await noMercadoPago(businessId, token, () => mp(token).consultarAssinatura(token.accessToken, pendenteId));
      if (p?.status === 'authorized') {
        await clubeCartaoService.aoAvisoAssinatura(businessId, pendenteId);
        return;
      }
    }
    try {
      await clubeService.cancelar(businessId, c.id);
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
    }
    await avisarDona(
      businessId, 'Assinatura no cartão cancelada',
      `${c.client.name} · ${c.oferta.nome} — cancelada no Mercado Pago. O clube vale até o fim do período pago.`,
      'clube_cartao',
    );
  },

  /** Aviso de uma cobrança mensal da assinatura. */
  async aoAvisoCobrancaAssinatura(businessId: string, cobrancaAssinaturaId: string): Promise<void> {
    const token = await tokenMercadoPago(businessId);
    if (!token) return;
    const cob = await noMercadoPago(businessId, token, () => mp(token).consultarCobrancaAssinatura(token.accessToken, cobrancaAssinaturaId));
    if (!cob?.pagamento) return;
    const c = await contratoDaAssinatura(businessId, token, cob.assinaturaId);
    if (!c) return;
    if (cob.pagamento.status === 'approved') {
      await clubeCartaoService.registrarPagamento(businessId, c.id, {
        pagamentoId: cob.pagamento.id, valor: cob.pagamento.valor, forma: 'cartao_automatico',
      });
    } else if (cob.pagamento.status === 'rejected') {
      await clubeCartaoService.registrarRecusa(businessId, c.id, cob.motivoRecusa ?? 'recusado');
    }
  },

  /** Confere no Mercado Pago os pagamentos do Pix de plano B de uma cobrança do salão. */
  async conferirPixPlanoB(businessId: string, cobrancaId: string): Promise<void> {
    const cobranca = await prisma.clubeCobranca.findFirst({ where: { id: cobrancaId, businessId }, select: { id: true } });
    if (!cobranca) return;
    const token = await tokenMercadoPago(businessId);
    if (!token) return;
    const pagamentos = await noMercadoPago(businessId, token, () =>
      mp(token).buscarPorReferencia(token.accessToken, referenciaPixClube(cobrancaId)));
    for (const p of pagamentos) await clubeCartaoService.aoPagamentoPix(businessId, cobrancaId, p);
  },

  /** Pagamento do Pix de plano B, já conferido no Mercado Pago. */
  async aoPagamentoPix(businessId: string, cobrancaId: string, pagamento: PagamentoGateway): Promise<void> {
    if (pagamento.status !== 'approved') return;
    const cobranca = await prisma.clubeCobranca.findFirst({ where: { id: cobrancaId, businessId } });
    if (!cobranca) return;
    await clubeCartaoService.registrarPagamento(businessId, cobranca.contratoId, {
      pagamentoId: pagamento.id, valor: pagamento.valor, forma: 'pix',
    });
  },
};
