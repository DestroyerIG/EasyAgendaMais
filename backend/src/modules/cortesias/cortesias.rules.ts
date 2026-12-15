import type { PrazoCortesia, SituacaoCortesia } from './cortesias.types.js';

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
 * Status do negócio quando a cortesia acaba. Só volta ao de antes se há cobrança adiada que ainda vai
 * ser feita: assinatura cancelada durante a cortesia não cobra mais ninguém, então pede assinatura nova.
 */
export function statusAoVencer(c: {
  cobrancaAdiada: boolean;
  statusAssinaturaAnterior: string;
  assinaturaCancelada?: boolean;
}): 'active' | 'trialing' | 'incomplete' {
  if (!c.cobrancaAdiada || c.assinaturaCancelada) return 'incomplete';
  return c.statusAssinaturaAnterior === 'trialing' ? 'trialing' : 'active';
}

const STATUS_COM_PERIODO = new Set(['active', 'trialing', 'pending']);

export function fimDoPeriodoPago(ctx: { status: string; fimDoPeriodo: Date | null }): Date | null {
  return STATUS_COM_PERIODO.has(ctx.status) ? ctx.fimDoPeriodo : null;
}

export function dataBr(d: Date): string {
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export function mensagemEmCortesia(fim: Date | null): string {
  return fim ? `Você está em cortesia até ${dataBr(fim)}.` : 'Você está em cortesia sem prazo.';
}
