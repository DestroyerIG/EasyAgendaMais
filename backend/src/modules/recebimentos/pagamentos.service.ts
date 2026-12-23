import logger from '../../utils/logger.js';
// @ts-ignore — sendWhatsAppMessage é um serviço JS legado ainda não tipado
import { sendWhatsAppMessage } from '../../services/whatsapp/index.js';
import { avisarSinalConfirmado } from '../appointments/sinalConfirmado.js';
import { notificationsService } from '../notifications/notifications.service.js';
import { comandasService } from '../comandas/comandas.service.js';
import { clubeCartaoService } from '../clube/clubeCartao.service.js';
import { conexaoService } from './conexao.service.js';
import { GatewayIndisponivel, GatewayRecusou, GatewayTokenInvalido } from './gateways/index.js';
import { infinitePay } from './gateways/infinitePay.js';
import { gatewayDe } from './gateways/porId.js';
import { recebimentosRepository as repo } from './recebimentos.repository.js';
import { centavos, decidirPagamento, decidirSaldo, gatewayDisponivel, nomeDoGateway, reais, type Decisao } from './recebimentos.rules.js';
import type { GatewayId, PagamentoGateway } from './recebimentos.types.js';

// Pagamentos do sinal. O aviso do gateway só diz onde olhar: a prova é sempre a busca feita com o
// token do negócio. Webhook e rotina caem no mesmo processarCobranca, e as repetições não têm efeito.

const GATEWAY: GatewayId = 'mercadopago';
const JANELA_APOS_VENCER_MS = 30 * 60 * 1000;
// Cartão em análise: conferido por mais 24 horas, a cada 15 minutos.
const JANELA_CARTAO_MS = 24 * 60 * 60 * 1000;
const PASSO_CARTAO_MIN = 15;
// Ao reconectar, confere o que venceu nos últimos 7 dias: o pagamento pode ter entrado com a conexão caída.
const JANELA_RECONEXAO_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Pix de plano B do clube no cartão: a referência leva a cobrança do clube.
const PIX_DO_CLUBE = /^clube-pix:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const MENSAGEM_AO_CLIENTE = 'O negócio vai entrar em contato com você sobre o seu sinal.';

type Cobranca = NonNullable<Awaited<ReturnType<typeof repo.cobrancaComReserva>>>;
type Token = { gateway: GatewayId; accessToken: string };

/** Chamada ao gateway: acesso revogado pede reconexão; indisponível fica para a próxima rodada. */
async function consultarGateway<T>(businessId: string, token: Token, chamada: () => Promise<T>): Promise<T | null> {
  try {
    return await chamada();
  } catch (e) {
    if (e instanceof GatewayTokenInvalido) {
      // Um 401 pode vir de um id escolhido por quem avisou: só a conta prova que o acesso caiu.
      if (await conexaoService.acessoRevogado(businessId, token.gateway, token.accessToken)) await conexaoService.marcarReconectar(businessId, e.message);
      return null;
    }
    if (e instanceof GatewayIndisponivel || e instanceof GatewayRecusou) {
      logger.warn({ businessId, erro: e.name }, 'Recebimentos: gateway não respondeu à consulta');
      return null;
    }
    throw e;
  }
}

async function alertarNegocio(businessId: string, title: string, description: string): Promise<void> {
  try {
    await notificationsService.notify(businessId, { type: 'recebimento_alerta', title, description });
  } catch (e) {
    logger.warn({ err: e, businessId }, 'Recebimentos: alerta não enviado');
  }
}

async function avisarConfirmada(cobrancaId: string): Promise<void> {
  const reserva = await repo.reservaDaCobranca(cobrancaId);
  if (!reserva) {
    logger.warn({ cobrancaId }, 'Recebimentos: reserva confirmada não encontrada para avisar');
    return;
  }
  await avisarSinalConfirmado(reserva);
}

/** Pago, mas a reserva não pode ser confirmada: o negócio decide e o cliente fica sabendo. */
async function avisarPagoSemReserva(c: Cobranca): Promise<void> {
  const reserva = await repo.reservaDaCobranca(c.id);
  if (!reserva) return;
  await alertarNegocio(
    c.businessId,
    'Sinal pago, mas a reserva não foi confirmada',
    `${reserva.client.name} pagou ${reais(c.valor)}, mas o horário não está mais reservado. Fale com a pessoa, confira no ${nomeDoGateway(c.gateway as GatewayId)} e devolva se for o caso.`,
  );
  try {
    await sendWhatsAppMessage(reserva.client.phone, MENSAGEM_AO_CLIENTE, { businessId: c.businessId, origin: 'pix_recibo' });
  } catch (e) {
    logger.warn({ err: e, cobrancaId: c.id }, 'Recebimentos: mensagem ao cliente não enviada');
  }
}

async function avisarDuplicado(c: Cobranca): Promise<void> {
  const reserva = await repo.reservaDaCobranca(c.id);
  if (!reserva) return;
  await alertarNegocio(
    c.businessId,
    'Possível sinal pago em dobro',
    `${reserva.client.name} pode ter pago ${reais(c.valor)} a mais nesta reserva. Confira no ${nomeDoGateway(c.gateway as GatewayId)} e devolva se for o caso.`,
  );
}

async function avisarEstorno(c: Cobranca, situacao: 'devolvida' | 'contestada'): Promise<void> {
  const reserva = await repo.reservaDaCobranca(c.id);
  if (!reserva) return;
  const [titulo, fato] = situacao === 'devolvida' ? ['Sinal devolvido', 'foi devolvido'] : ['Sinal contestado', 'foi contestado'];
  await alertarNegocio(
    c.businessId,
    titulo,
    `O sinal de ${reais(c.valor)} de ${reserva.client.name} ${fato}. Confira no ${nomeDoGateway(c.gateway as GatewayId)}. A reserva não mudou: você decide se ela continua.`,
  );
}

async function aplicar(decisao: Decisao, c: Cobranca, p: PagamentoGateway): Promise<void> {
  switch (decisao) {
    case 'ignorar':
      return;
    case 'confirmar': {
      const { confirmou } = await repo.marcarPagaEConfirmar(c.id, p);
      if (confirmou) await avisarConfirmada(c.id);
      return;
    }
    case 'reativar': {
      const resultado = await repo.marcarPagaEReativar(c.id, p);
      if (resultado === 'reativada') await avisarConfirmada(c.id);
      if (resultado === 'ocupado') await avisarPagoSemReserva(c);
      return;
    }
    case 'alertar_atrasado':
      if (await repo.marcarPaga(c.id, p)) await avisarPagoSemReserva(c);
      return;
    case 'alertar_duplicado': {
      // Segundo pagamento da mesma cobrança: ela já guarda o primeiro, então o repetido ganha linha própria.
      const registrou = c.situacao === 'paga' ? await repo.registrarPagamentoRepetido(c, p) : await repo.marcarPaga(c.id, p);
      if (registrou) await avisarDuplicado(c);
      return;
    }
    case 'marcar_recusada':
      await repo.marcarRecusada(c.id);
      return;
    case 'marcar_devolvida':
      if (await repo.marcarEstorno(c, p, 'devolvida')) await avisarEstorno(c, 'devolvida');
      return;
    case 'marcar_contestada':
      if (await repo.marcarEstorno(c, p, 'contestada')) await avisarEstorno(c, 'contestada');
  }
}

/** Pagamento do saldo da comanda: quita a cobrança e fecha a comanda; qualquer falha vira aviso ao dono. */
async function avaliarSaldo(c: Cobranca, p: PagamentoGateway): Promise<void> {
  const decisao = decidirSaldo({ cobranca: c, pagamento: p });
  if (decisao === 'ignorar') return;
  logger.info({ cobrancaId: c.id, pagamentoId: p.id, decisao }, 'Recebimentos: decisão sobre pagamento do saldo');
  const cliente = (await repo.reservaDaCobranca(c.id))?.client.name ?? 'O cliente';
  const gateway = nomeDoGateway(c.gateway as GatewayId);
  switch (decisao) {
    case 'quitar': {
      // Quem não conseguiu marcar (aviso repetido, outro processo na frente) não fecha nem avisa de novo.
      if (!(await repo.marcarPaga(c.id, p))) return;
      // A comanda está paga: outra cobrança pendente dela a manteria travada e impediria o fechamento.
      await repo.cancelarSaldoPendente(c.appointmentId);
      const r = await comandasService.fecharPorPagamento({
        appointmentId: c.appointmentId, businessId: c.businessId, userId: c.usuarioId, valor: p.valor, forma: p.formaPaga,
      });
      const aviso = avisoDoFechamento(r, cliente, p.valor, gateway);
      if (aviso) await alertarNegocio(c.businessId, aviso.titulo, aviso.texto);
      return;
    }
    case 'marcar_recusada':
      await repo.marcarRecusada(c.id);
      return;
    case 'marcar_cancelada':
      await repo.marcarCancelada(c.id);
      return;
    case 'marcar_devolvida':
    case 'marcar_contestada': {
      const situacao = decisao === 'marcar_devolvida' ? 'devolvida' : 'contestada';
      if (await repo.marcarEstorno(c, p, situacao)) {
        await alertarNegocio(
          c.businessId, situacao === 'devolvida' ? 'Pagamento devolvido' : 'Pagamento contestado',
          `O pagamento de ${reais(p.valor)} de ${cliente} ${situacao === 'devolvida' ? 'foi devolvido' : 'foi contestado'}. Confira no ${gateway}.`,
        );
      }
      return;
    }
    case 'alertar_duplicado':
      if (await repo.registrarPagamentoRepetido(c, p)) {
        await alertarNegocio(
          c.businessId, 'Possível pagamento em dobro',
          `${cliente} pode ter pago ${reais(p.valor)} a mais nesta comanda. Confira no ${gateway} e devolva se for o caso.`,
        );
      }
      return;
    case 'alertar_valor_diferente':
      await alertarNegocio(
        c.businessId, 'Pagamento de valor diferente',
        `${cliente} pagou ${reais(p.valor)}, mas a cobrança era de ${reais(c.valor)}. A comanda não foi fechada: confira no ${gateway}.`,
      );
  }
}

function avisoDoFechamento(
  r: Awaited<ReturnType<typeof comandasService.fecharPorPagamento>>, cliente: string, valor: number, gateway: string,
): { titulo: string; texto: string } | null {
  switch (r) {
    case 'fechada':
      return null;
    case 'caixa_fechado':
      return { titulo: 'Pagamento recebido, falta fechar a comanda', texto: `${cliente} pagou ${reais(valor)} pelo ${gateway}. Abra o caixa de hoje e feche a comanda.` };
    case 'ja_fechada':
      return { titulo: 'Pagamento recebido de comanda já fechada', texto: `${cliente} pagou ${reais(valor)} pelo ${gateway}, mas a comanda já estava fechada. Confira e devolva se for o caso.` };
    case 'valor_diferente':
      return { titulo: 'Pagamento não bate com a comanda', texto: `${cliente} pagou ${reais(valor)} pelo ${gateway}, mas o saldo da comanda mudou. A comanda não foi fechada: confira no ${gateway}.` };
    default:
      return { titulo: 'Não conseguimos fechar a comanda sozinhos', texto: `${cliente} pagou ${reais(valor)} pelo ${gateway}. Feche a comanda manualmente.` };
  }
}

/** Relê a cobrança a cada pagamento: o anterior pode ter acabado de mudar a situação. */
async function avaliar(cobrancaId: string, pagamento: PagamentoGateway): Promise<void> {
  const c = await repo.cobrancaComReserva(cobrancaId);
  if (!c) return;
  if (c.tipo === 'saldo') return avaliarSaldo(c, pagamento);
  const decisao = decidirPagamento({
    cobranca: c,
    pagamento,
    reserva: c.appointment,
    outraCobrancaPaga: await repo.outraCobrancaPaga(c.appointmentId, c.id),
    agora: new Date(),
  });
  if (pagamento.status === 'approved' && pagamento.referencia === c.id && centavos(pagamento.valor) !== centavos(c.valor)) {
    logger.warn({ cobrancaId, pagamentoId: pagamento.id }, 'Recebimentos: pagamento aprovado com valor diferente da cobrança');
  }
  if (decisao !== 'ignorar') logger.info({ cobrancaId, pagamentoId: pagamento.id, decisao }, 'Recebimentos: decisão sobre pagamento');
  await aplicar(decisao, c, pagamento);
}

/** Com um aprovado na referência, os recusados são só tentativas anteriores e ficam de fora. */
function emOrdemDeAvaliacao(pagamentos: PagamentoGateway[]): PagamentoGateway[] {
  const aprovados = pagamentos.filter((p) => p.status === 'approved');
  if (aprovados.length === 0) return pagamentos;
  return [...aprovados, ...pagamentos.filter((p) => p.status !== 'approved' && p.status !== 'rejected')];
}

async function conferirCobranca(cobrancaId: string): Promise<void> {
  const c = await repo.cobrancaComReserva(cobrancaId);
  if (!c) return;
  const token = await conexaoService.tokenAtivo(c.businessId);
  if (!token) {
    logger.warn({ cobrancaId, businessId: c.businessId }, 'Recebimentos: negócio sem conexão ativa para conferir a cobrança');
    return;
  }
  let pagamentos: PagamentoGateway[] | null;
  if (c.forma === 'point') {
    // A ordem da maquininha não aparece na busca de pagamentos por referência: confere pela própria ordem.
    const idOrdem = c.idExterno;
    if (!idOrdem) return;
    const p = await consultarGateway(c.businessId, token, () => gatewayDe(token.gateway).consultarOrdem(token.accessToken, idOrdem));
    pagamentos = p ? [p] : [];
  } else {
    pagamentos = await consultarGateway(
      c.businessId, token, () => gatewayDe(token.gateway).buscarPorReferencia(token.accessToken, c.id),
    );
  }
  for (const p of emOrdemDeAvaliacao(pagamentos ?? [])) await avaliar(c.id, p);
}

export const pagamentosService = {
  /**
   * Confirmação da InfinitePay (webhook ou volta do cliente): a prova é a conferência feita com a chave do negócio.
   * Nunca lança. 'ok' só quando não há o que confirmar (cobrança que não é nossa, order_nsu trocado, não pago)
   * ou quando a confirmação foi aplicada; em qualquer outro caso, 'tentar_de_novo' para a InfinitePay repetir.
   */
  async confirmarInfinitePay(d: { cobrancaId: string; transactionNsu: string; fatura: string; orderNsu: string }): Promise<'ok' | 'tentar_de_novo'> {
    try {
      if (d.orderNsu !== d.cobrancaId) return 'ok';
      const c = await repo.cobrancaComReserva(d.cobrancaId);
      if (!c || c.gateway !== 'infinitepay') return 'ok';
      // Daqui em diante a cobrança é nossa: sem conferir, o pagamento pode se perder, então pede nova tentativa.
      const conta = await conexaoService.credencial(c.businessId);
      if (!conta) {
        logger.warn({ cobrancaId: d.cobrancaId, businessId: c.businessId }, 'Recebimentos: negócio sem conexão ativa da InfinitePay para conferir a cobrança');
        return 'tentar_de_novo';
      }
      let pagamento: PagamentoGateway | null;
      try {
        pagamento = await infinitePay.conferirPagamento(conta.cred, { cobrancaId: c.id, transactionNsu: d.transactionNsu, fatura: d.fatura });
      } catch (e) {
        if (e instanceof GatewayTokenInvalido) {
          if (await conexaoService.acessoRevogado(c.businessId, 'infinitepay')) await conexaoService.marcarReconectar(c.businessId, e.message);
        } else if (e instanceof GatewayRecusou) {
          logger.warn({ cobrancaId: c.id, erro: e.name }, 'Recebimentos: InfinitePay recusou a conferência');
        } else if (!(e instanceof GatewayIndisponivel)) {
          throw e;
        }
        return 'tentar_de_novo';
      }
      if (pagamento) await avaliar(c.id, pagamento);
      return 'ok';
    } catch (e) {
      logger.error({ err: e, cobrancaId: d.cobrancaId }, 'Recebimentos: falha ao confirmar o pagamento da InfinitePay');
      return 'tentar_de_novo';
    }
  },

  /** Aviso do gateway. Nunca lança: quem chama já respondeu 200. */
  async processarAviso(aviso: {
    contaId: string;
    tipo: 'order' | 'payment' | 'subscription_preapproval' | 'subscription_authorized_payment';
    recursoId: string;
  }): Promise<void> {
    if (!gatewayDisponivel('mercadopago')) return;
    const { contaId, tipo, recursoId } = aviso;
    try {
      const conexao = await conexaoService.porContaExterna(GATEWAY, contaId);
      if (!conexao) {
        logger.warn({ contaId, recursoId }, 'Recebimentos: aviso de conta sem conexão');
        return;
      }
      const { businessId } = conexao;
      const token = await conexaoService.tokenAtivo(businessId);
      if (!token) {
        logger.warn({ contaId, recursoId, businessId }, 'Recebimentos: aviso de negócio sem token utilizável');
        return;
      }
      // Clube no cartão: a assinatura e as cobranças dela são conferidas pelo clube.
      if (tipo === 'subscription_preapproval') return await clubeCartaoService.aoAvisoAssinatura(businessId, recursoId);
      if (tipo === 'subscription_authorized_payment') return await clubeCartaoService.aoAvisoCobrancaAssinatura(businessId, recursoId);
      const referencia = await consultarGateway(
        businessId, token, () => gatewayDe(token.gateway).referenciaDoRecurso(token.accessToken, { tipo, id: recursoId }),
      );
      const pixDoClube = referencia ? PIX_DO_CLUBE.exec(referencia)?.[1] : undefined;
      if (pixDoClube) return await clubeCartaoService.conferirPixPlanoB(businessId, pixDoClube);
      // A conta também recebe pagamentos que não são sinais: esses têm outra referência, ou nenhuma.
      if (!referencia || !UUID.test(referencia)) return;
      if (!(await repo.cobrancaDoNegocio(referencia, businessId))) {
        logger.warn({ contaId, recursoId, businessId }, 'Recebimentos: referência do aviso não é cobrança deste negócio');
        return;
      }
      await pagamentosService.processarCobranca(referencia);
    } catch (e) {
      logger.error({ err: e, contaId, recursoId }, 'Recebimentos: falha ao processar o aviso');
    }
  },

  /** Busca os pagamentos da cobrança no gateway e aplica a decisão a cada um. Nunca lança. */
  async processarCobranca(cobrancaId: string): Promise<void> {
    try {
      await conferirCobranca(cobrancaId);
    } catch (e) {
      logger.error({ err: e, cobrancaId }, 'Recebimentos: falha ao processar a cobrança');
    }
  },

  /** Depois de (re)conectar: confere as cobranças do negócio que podem ter sido pagas com a conexão caída. Nunca lança. */
  async conferirAoReconectar(businessId: string, agora: Date = new Date()): Promise<void> {
    try {
      const desde = new Date(agora.getTime() - JANELA_RECONEXAO_MS);
      for (const { id } of await repo.cobrancasDoNegocioParaConferir(businessId, desde)) await pagamentosService.processarCobranca(id);
    } catch (e) {
      logger.error({ err: e, businessId }, 'Recebimentos: falha ao conferir as cobranças ao reconectar');
    }
  },

  /** Rede de segurança para avisos perdidos: roda a cada minuto. Nunca lança. */
  async conferirPendentes(agora: Date = new Date()): Promise<void> {
    // Só confere cobranças do Mercado Pago: a InfinitePay não tem consulta por referência.
    if (!gatewayDisponivel('mercadopago')) return;
    try {
      const limite = new Date(agora.getTime() - JANELA_APOS_VENCER_MS);
      const limiteCartao = agora.getMinutes() % PASSO_CARTAO_MIN === 0 ? new Date(agora.getTime() - JANELA_CARTAO_MS) : undefined;
      for (const { id } of await repo.cobrancasParaConferir(limite, limiteCartao)) await pagamentosService.processarCobranca(id);
      // Saldo do balcão que passou do prazo sem pagamento: a conferência acima já teve a chance de achá-lo.
      await repo.expirarSaldosVencidos(new Date(agora.getTime() - 2 * 60 * 1000));
    } catch (e) {
      logger.error({ err: e }, 'Recebimentos: falha ao conferir as cobranças pendentes');
    }
  },
};
