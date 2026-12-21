import logger from '../../utils/logger.js';
import { auditLogService } from '../../services/auditLogService.js';
import { billingService } from '../../services/billingService.js';
import { emailService } from '../../services/emailService.js';
import { normalizeInternalSubscriptionStatus } from '../../services/billing/statusMapper.js';
import { estadoContaService } from '../conta/estadoConta.service.js';
import { DIAS_ANTES_DO_AVISO, DIAS_ATE_COBRAR, INDICADOS_ATIVOS } from '../embaixadores/embaixadores.constantes.js';
import { indicacoesService } from '../indicacoes/indicacoes.service.js';
import {
  gratuidadeRepository as repo,
  type LinhaAviso,
  type LinhaGratuidade,
  type LinhaSemCortesia,
  type TipoAviso,
} from './gratuidade.repository.js';
import { decidirGratuidade, podeReativar } from './gratuidade.rules.js';
import { cortesiasService } from './cortesias.service.js';

const MS_DIA = 86_400_000;
/** O cron pode rodar alguns segundos antes do horário da véspera. */
const FOLGA_MS = 3_600_000;
const DIAS_AVISO_TERMINO = 7;

const VALENDO = new Set(['active', 'trialing', 'pending', 'past_due']);

const reativacaoDe = (l: LinhaSemCortesia, ativos: number) =>
  podeReativar({
    ativos,
    ultimaSituacao: l.ultima_situacao,
    planoCortesia: l.plano_cortesia,
    planoAtual: l.plano_atual,
    assinaturaValendo: VALENDO.has(normalizeInternalSubscriptionStatus(l.subscription_status)),
    negocioAtivo: l.ativo,
  });

async function auditar(acao: string, l: LinhaGratuidade, detalhes: Record<string, unknown>): Promise<void> {
  try {
    await auditLogService.logAdminAction({
      actionType: acao, actorUserId: null, targetBusinessId: l.business_id,
      resourceType: 'cortesia', resourceId: l.business_id, details: { cortesiaId: l.id, ...detalhes },
    });
  } catch (err) {
    logger.error({ err, acao, cortesiaId: l.id }, 'Falha ao registrar auditoria da gratuidade');
  }
}

/** Asaas antes do banco: se ele recusar, nada é gravado e a rotina tenta de novo amanhã. */
async function aplicar(l: LinhaGratuidade, ativos: number, agora: Date): Promise<'mantida' | 'tolerada' | null> {
  const fimLido = new Date(l.fim);
  const d = decidirGratuidade(
    { fim: fimLido, garantidaAte: l.garantida_ate, conquistadaEm: l.conquistada_em, toleranciaDesde: l.tolerancia_desde },
    ativos,
    agora,
  );
  if (d.tipo === 'nada') return null;

  const mover = !l.assinatura_cancelada && (d.tipo === 'tolerar' || d.fim.getTime() !== fimLido.getTime());
  const cobrancaAdiada = mover
    ? await billingService.moverCobrancaRecorrente(l.business_id, new Date(d.fim.getTime() + DIAS_ATE_COBRAR * MS_DIA))
    : null;
  const mudanca = { id: l.id, fimLido, fim: d.fim, cobrancaAdiada, agora };
  const gravou = d.tipo === 'manter' ? await repo.manter(mudanca) : await repo.tolerar(mudanca);
  if (!gravou) {
    logger.warn({ cortesiaId: l.id }, 'Gratuidade: a cortesia mudou durante a rotina');
    return null;
  }
  estadoContaService.invalidar(l.business_id);
  const acao = d.tipo === 'tolerar' ? 'GRATUIDADE_TOLERANCIA' : d.conquistouAgora ? 'GRATUIDADE_CONQUISTADA' : 'GRATUIDADE_MANTIDA';
  await auditar(acao, l, { ativos, fim: d.fim.toISOString(), cobrancaAdiada });
  return d.tipo === 'manter' ? 'mantida' : 'tolerada';
}

export interface ResultadoGratuidade {
  mantidas: number;
  toleradas: number;
  reativadas: number;
  /** Cortesias que não puderam ser ajustadas: não vencem hoje. */
  falharam: Set<string>;
}

export const gratuidadeService = {
  async rodar(agora: Date = new Date()): Promise<ResultadoGratuidade> {
    const r: ResultadoGratuidade = { mantidas: 0, toleradas: 0, reativadas: 0, falharam: new Set() };
    const [ativas, sem] = await Promise.all([repo.ativas(), repo.semCortesia()]);
    const contagem = await indicacoesService.ativosDe([...ativas, ...sem].map((l) => l.embaixador_id), agora);

    for (const l of ativas) {
      try {
        const feito = await aplicar(l, contagem.get(l.embaixador_id) ?? 0, agora);
        if (feito === 'mantida') r.mantidas += 1;
        if (feito === 'tolerada') r.toleradas += 1;
      } catch (err) {
        r.falharam.add(l.id);
        logger.error({ err, cortesiaId: l.id }, 'Gratuidade: falha ao ajustar a cortesia');
      }
    }
    for (const l of sem) {
      if (reativacaoDe(l, contagem.get(l.embaixador_id) ?? 0) !== 'sim') continue;
      try {
        await cortesiasService.conceder(
          l.business_id,
          { plano: String(l.plano_cortesia), prazoMeses: 1, reason: `Voltou a ter ${INDICADOS_ATIVOS} indicados ativos` },
          null,
          null,
          { automatica: true },
        );
        r.reativadas += 1;
      } catch (err) {
        logger.error({ err, businessId: l.business_id }, 'Gratuidade: falha ao reativar a cortesia');
      }
    }
    return r;
  },

  /** E-mails pendentes. O que não sair fica para a rotina do dia seguinte. */
  async avisar(agora: Date = new Date()): Promise<void> {
    const [conquistas, faltas, terminos] = [
      await repo.conquistasSemAviso(),
      await repo.faltasSemAviso(new Date(agora.getTime() - DIAS_ANTES_DO_AVISO * MS_DIA + FOLGA_MS)),
      await repo.terminosSemAviso(new Date(agora.getTime() - DIAS_AVISO_TERMINO * MS_DIA)),
    ];
    const enviar = async (l: LinhaAviso, tipo: TipoAviso, envio: () => Promise<{ delivered: boolean }>) => {
      try {
        if ((await envio()).delivered) await repo.marcarAviso(l.id, tipo);
      } catch (err) {
        logger.error({ err, cortesiaId: l.id, tipo }, 'Gratuidade: e-mail não enviado');
      }
    };
    const contagem = faltas.length > 0 ? await indicacoesService.ativosDe(faltas.map((l) => l.embaixador_id), agora) : new Map<string, number>();

    for (const l of conquistas) {
      await enviar(l, 'conquista', () => emailService.sendGratuidadeAtiva({ to: l.email, nome: l.nome }));
    }
    for (const l of faltas) {
      await enviar(l, 'falta', () =>
        emailService.sendGratuidadeRepor({ to: l.email, nome: l.nome, ativos: contagem.get(l.embaixador_id) ?? 0, ate: l.fim }));
    }
    for (const l of terminos) {
      await enviar(l, 'termino', () =>
        emailService.sendGratuidadeTerminou({ to: l.email, nome: l.nome, cobrancaVolta: l.cobranca_volta, podeVoltar: l.aprovado }));
    }
  },

  /**
   * Rotina das 03:10. A ordem importa: quem repôs no último dia é mantido antes de a cortesia vencer. Se a
   * contagem falhar, a exceção sobe e nenhuma cortesia vence hoje.
   */
  async rotinaDiaria(agora: Date = new Date()): Promise<ResultadoGratuidade & { vencidas: number }> {
    const r = await this.rodar(agora);
    const vencidas = await cortesiasService.vencerExpiradas(agora, r.falharam);
    await this.avisar(agora);
    return { ...r, vencidas };
  },

  /** Embaixadores com os 3 ativos cuja cortesia só a equipe pode conceder. */
  async dependemDoAdmin(agora: Date = new Date()): Promise<Set<string>> {
    const sem = await repo.semCortesia();
    const contagem = await indicacoesService.ativosDe(sem.map((l) => l.embaixador_id), agora);
    return new Set(
      sem.filter((l) => reativacaoDe(l, contagem.get(l.embaixador_id) ?? 0) === 'admin').map((l) => l.embaixador_id),
    );
  },
};
