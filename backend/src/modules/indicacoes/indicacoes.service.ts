import logger from '../../utils/logger.js';
import { apelidoValido, normalizarApelido } from '../embaixadores/embaixadores.rules.js';
import { indicacoesRepository as repo } from './indicacoes.repository.js';
import { DESCONTO_INDICACAO_PERCENTUAL, motivoAutoindicacao, primeiroNome } from './indicacoes.rules.js';
import type { CodigoConferido, OrigemIndicacao } from './indicacoes.types.js';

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
};
