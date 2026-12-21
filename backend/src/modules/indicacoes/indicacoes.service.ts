import logger from '../../utils/logger.js';
import { apelidoValido, normalizarApelido } from '../embaixadores/embaixadores.rules.js';
import { gratuidadeDe } from '../cortesias/gratuidade.rules.js';
import { indicacoesRepository as repo, type LinhaIndicado } from './indicacoes.repository.js';
import {
  DESCONTO_INDICACAO_PERCENTUAL,
  indicadoAtivo,
  motivoAutoindicacao,
  planoTemDesconto,
  primeiroNome,
  valorDoDesconto,
} from './indicacoes.rules.js';
import type { CodigoConferido, Indicado, OrigemIndicacao, ResumoIndicacoes, SituacaoIndicacao } from './indicacoes.types.js';

async function embaixadorDoCodigo(codigo: string | null | undefined) {
  const apelido = normalizarApelido(codigo ?? '');
  return apelidoValido(apelido) ? repo.embaixadorPorApelido(apelido) : null;
}

/** Indicação nunca derruba cadastro nem pagamento: a falha vai para o log e o fluxo segue sem ela. */
async function semDerrubar(oQue: string, dados: Record<string, unknown>, fazer: () => Promise<void>): Promise<void> {
  try {
    await fazer();
  } catch (err) {
    logger.error({ err, ...dados }, `Falha na indicação: ${oQue}`);
  }
}

const estaAtivo = (i: LinhaIndicado, agora: Date): boolean =>
  indicadoAtivo(
    {
      situacao: i.situacao,
      primeiroPagamentoEm: i.primeiro_pagamento_em,
      negocioAtivo: i.negocio_ativo,
      emCortesia: i.em_cortesia,
      status: i.status_assinatura,
      inadimplenteDesde: i.inadimplente_desde,
      fimDoPeriodo: i.fim_do_periodo,
    },
    agora,
  );

/** Contexto de cobrança do negócio (subscriptionRepository.getBusinessBillingContext). */
type ContextoCobranca = Record<string, unknown> & { id?: unknown };

/** Pagou a 1ª cheia no cartão (antes de o desconto entrar nela): o guardado ainda vai entrar na segunda. */
const esperaASegunda = (negocio: ContextoCobranca): boolean => {
  const m = negocio.metadata as { descontoPrimeiraMensalidade?: { indicacao?: boolean } | null } | null | undefined;
  return m?.descontoPrimeiraMensalidade?.indicacao === true;
};

export const indicacoesService = {
  async conferir(codigo: string): Promise<CodigoConferido | null> {
    const e = await embaixadorDoCodigo(codigo);
    return e ? { apelido: e.apelido, nome: primeiroNome(e.nome) } : null;
  },

  /** Sempre grava: refazer o cadastro sem código (ou com código desconhecido) apaga a indicação anterior. */
  guardarNoPendente(pendenteId: string, codigo: string | undefined, origem: OrigemIndicacao | undefined): Promise<void> {
    return semDerrubar('guardar no cadastro pendente', { pendenteId }, async () => {
      const e = await embaixadorDoCodigo(codigo);
      if (codigo && !e) logger.info({ pendenteId }, 'Código de indicação desconhecido no cadastro');
      await repo.gravarNoPendente(pendenteId, e?.id ?? null, e ? (origem ?? 'codigo') : null);
    });
  },

  /** Chamado uma vez, quando o negócio acaba de ser criado. */
  async registrarDoCadastro(n: {
    pendenteId: string;
    businessId: string;
    email: string;
    whatsapp: string;
    cpfCnpj: string | null;
  }): Promise<void> {
    await semDerrubar('registrar no negócio', { businessId: n.businessId }, async () => {
      const indicacao = await repo.doPendente(n.pendenteId);
      if (!indicacao) return;
      const motivo = motivoAutoindicacao(n, await repo.contatosDoEmbaixador(indicacao.embaixadorId));
      await repo.inserir({
        embaixadorId: indicacao.embaixadorId,
        businessId: n.businessId,
        origem: indicacao.origem,
        situacao: motivo ? 'autoindicacao' : 'valida',
        motivo,
        descontoPercentual: motivo ? 0 : DESCONTO_INDICACAO_PERCENTUAL,
      });
    });
    await semDerrubar('ligar o embaixador ao negócio', { businessId: n.businessId }, () =>
      repo.ligarEmbaixadorPeloEmail(n.businessId, n.email),
    );
  },

  /** Direito ao desconto da indicação, sem olhar o plano. */
  async direitoAoDesconto(negocio: ContextoCobranca | null): Promise<{ nome: string; percentual: number } | null> {
    if (!negocio?.id || (negocio.ja_pagou === true && !esperaASegunda(negocio))) return null;
    try {
      const d = await repo.descontoDoNegocio(String(negocio.id));
      return d ? { nome: primeiroNome(d.nome), percentual: Number(d.percentual) } : null;
    } catch (err) {
      logger.error({ err, businessId: negocio.id }, 'Falha na indicação: consultar o desconto');
      return null;
    }
  },

  async descontoDisponivel(
    negocio: ContextoCobranca | null,
    plano: string,
    base: number,
  ): Promise<{ nome: string; percentual: number; valor: number } | null> {
    if (!planoTemDesconto(plano)) return null;
    const direito = await this.direitoAoDesconto(negocio);
    const valor = direito ? valorDoDesconto(base, direito.percentual) : 0;
    return direito && valor > 0 ? { ...direito, valor } : null;
  },

  /** True para quem gastou agora; false se não havia direito ou ele já foi usado. Lança se o banco falhar. */
  gastarDesconto(businessId: string): Promise<boolean> {
    return repo.gastarDesconto(businessId);
  },

  devolverDesconto(businessId: string): Promise<void> {
    return repo.devolverDesconto(businessId);
  },

  async relatorio(embaixadorIds: string[], agora: Date = new Date()): Promise<Map<string, ResumoIndicacoes>> {
    if (embaixadorIds.length === 0) return new Map();
    const [indicados, cortesias] = await Promise.all([repo.indicadosDe(embaixadorIds), repo.cortesiasDe(embaixadorIds)]);
    return new Map(
      embaixadorIds.map((id) => {
        const validos = indicados.filter((i) => i.embaixador_id === id && i.situacao === 'valida');
        const pagos = validos.flatMap((i) => (i.primeiro_pagamento_em ? [i.primeiro_pagamento_em] : []));
        const c = cortesias.find((l) => l.embaixador_id === id);
        const gratuidade = gratuidadeDe(
          c ? { situacao: c.situacao, fim: c.fim, encerradaEm: c.encerrada_em, conquistadaEm: c.conquistada_em, toleranciaDesde: c.tolerancia_desde } : null,
          c?.aprovado ?? false,
        );
        const ativos = validos.filter((i) => estaAtivo(i, agora)).length;
        return [id, { cadastros: validos.length, pagantes: pagos.length, ativos, gratuidade }];
      }),
    );
  },

  /** Indicados com a assinatura em dia, por embaixador. */
  async ativosDe(embaixadorIds: string[], agora: Date = new Date()): Promise<Map<string, number>> {
    const total = new Map(embaixadorIds.map((id) => [id, 0]));
    if (total.size === 0) return total;
    for (const i of await repo.indicadosDe([...total.keys()])) {
      if (estaAtivo(i, agora)) total.set(i.embaixador_id, (total.get(i.embaixador_id) ?? 0) + 1);
    }
    return total;
  },

  async indicados(embaixadorId: string, agora: Date = new Date()): Promise<Indicado[]> {
    return (await repo.indicadosDe([embaixadorId])).map((i) => ({
      negocioId: i.business_id,
      negocio: i.negocio,
      criadoEm: i.criado_em.toISOString(),
      origem: i.origem,
      situacao: i.situacao,
      motivo: i.motivo,
      primeiroPagamentoEm: i.primeiro_pagamento_em ? i.primeiro_pagamento_em.toISOString().slice(0, 10) : null,
      ativo: estaAtivo(i, agora),
    }));
  },

  /** Quem indicou o negócio, para o detalhe no admin. */
  doNegocio(businessId: string): Promise<{ id: string; nome: string; situacao: SituacaoIndicacao } | null> {
    return repo.doNegocio(businessId);
  },

  /** Pix com desconto pago: o dinheiro já entrou, então falhar aqui só vai para o log. True se gastou agora. */
  async descontoPagoNoPix(businessId: string): Promise<boolean> {
    let gastou = false;
    await semDerrubar('marcar o desconto do Pix como usado', { businessId }, async () => {
      gastou = await repo.gastarDesconto(businessId);
    });
    return gastou;
  },
};
