import { AppError } from '../../utils/errors.js';
import { semACortesia } from '../cortesias/cortesias.rules.js';
import { anualVigente } from './anual.rules.js';

/** Assinar, cancelar e trocar de plano no mensal não valem enquanto o ano pago está correndo. */
export function recusarSeAnual(ctx: Record<string, unknown> | null): void {
  if (ctx && anualVigente(semACortesia(ctx) as { ciclo?: unknown }, new Date())) {
    throw new AppError(
      'Seu plano é anual e já está pago. Ele não renova sozinho, então não há o que cancelar ou trocar por aqui.',
      409,
      'ANUAL_VIGENTE',
    );
  }
}
