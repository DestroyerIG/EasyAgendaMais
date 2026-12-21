import { INDICADOS_ATIVOS } from '../embaixadores/embaixadores.constantes.js';
import type { GratuidadeAtiva, PrazoCortesia, SituacaoCortesia } from './cortesias.types.js';

// Regras puras da cortesia. São Paulo não tem horário de verão desde 2019: o deslocamento é fixo em -03:00
// (mesma premissa de painel.rules.ts), então "hora local" = UTC - 3h.
const OFFSET_SP_MS = 3 * 3_600_000;

export function inicioDaCortesia(agora: Date, fimPeriodoPago: Date | null): Date {
  return fimPeriodoPago && fimPeriodoPago.getTime() > agora.getTime() ? fimPeriodoPago : agora;
}

/** Soma meses de calendário no fuso de SP, limitando ao último dia do mês (31/01 + 1 → 28/02). */
export function fimDaCortesia(inicio: Date, prazo: PrazoCortesia): Date | null {
  if (prazo === null) return null;
  const local = new Date(inicio.getTime() - OFFSET_SP_MS);
  const ano = local.getUTCFullYear();
  const mes = local.getUTCMonth() + prazo;
  const ultimoDia = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  const dia = Math.min(local.getUTCDate(), ultimoDia);
  const fimLocal = Date.UTC(
    ano, mes, dia,
    local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds(), local.getUTCMilliseconds(),
  );
  return new Date(fimLocal + OFFSET_SP_MS);
}

export function cortesiaVigente(c: { situacao: SituacaoCortesia; fim: Date | null } | null, agora: Date): boolean {
  if (!c || c.situacao !== 'ativa') return false;
  return c.fim === null || c.fim.getTime() > agora.getTime();
}

/**
 * Status do negócio quando a cortesia acaba. `status` é o que a conta teria sem a cortesia (os webhooks o
 * mantêm em dia). Dias já pagos (ou de teste) que sobraram continuam valendo; com cobrança adiada que
 * ainda vai ser feita, segue como estava; sem nada disso, pede assinatura.
 */
export function statusAoVencer(c: {
  status: string;
  cobrancaAdiada: boolean;
  assinaturaCancelada: boolean;
  pagoAte: Date | null;
  agora: Date;
}): 'active' | 'trialing' | 'past_due' | 'incomplete' {
  if (c.status === 'canceled') return 'incomplete';
  const valendo = c.status === 'trialing' ? 'trialing' : 'active';
  const temDias = !!fimDoPeriodoPago({ status: c.status, fimDoPeriodo: c.pagoAte }) && c.pagoAte!.getTime() > c.agora.getTime();
  if (temDias) return valendo;
  if (!c.cobrancaAdiada || c.assinaturaCancelada) return 'incomplete';
  return c.status === 'past_due' || c.status === 'unpaid' ? 'past_due' : valendo;
}

const STATUS_COM_PERIODO = new Set(['active', 'trialing', 'pending']);
const MEIO_DIA_MS = 12 * 3_600_000;

/**
 * Até quando a conta já está paga. O Asaas manda só o dia do pagamento, que é gravado à meia-noite UTC
 * (véspera em SP): vai para o meio-dia UTC, para o dia não recuar.
 */
export function fimDoPeriodoPago(ctx: { status: string; fimDoPeriodo: Date | null }): Date | null {
  if (!ctx.fimDoPeriodo || !STATUS_COM_PERIODO.has(ctx.status)) return null;
  const ms = ctx.fimDoPeriodo.getTime();
  return ms % 86_400_000 === 0 ? new Date(ms + MEIO_DIA_MS) : ctx.fimDoPeriodo;
}

/**
 * Contexto de cobrança como a conta estaria sem a cortesia. Durante ela, `businesses` tem o plano da
 * cortesia e status 'active'; o plano e o status da cobrança ficam na linha da cortesia.
 */
export function semACortesia<T extends object | null>(ctx: T): T {
  const c = ctx as { cortesia_id?: unknown; plan?: unknown; subscription_status?: unknown; cortesia_plano_anterior?: unknown; cortesia_status_anterior?: unknown } | null;
  if (!c?.cortesia_id) return ctx;
  return {
    ...c,
    plan: c.cortesia_plano_anterior ?? c.plan,
    subscription_status: c.cortesia_status_anterior ?? c.subscription_status,
  } as T;
}

export function dataBr(d: Date): string {
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export function mensagemEmCortesia(fim: Date | null, gratuidade: GratuidadeAtiva | null = null): string {
  if (gratuidade === 'automatica') return `Seu plano está grátis enquanto você tiver ${INDICADOS_ATIVOS} indicados ativos.`;
  return fim ? `Você está em cortesia até ${dataBr(fim)}.` : 'Você está em cortesia sem prazo.';
}
