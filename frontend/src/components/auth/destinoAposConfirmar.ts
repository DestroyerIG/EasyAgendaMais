const PAGAMENTO = '/pagamento';

/**
 * Para onde vai quem acabou de ter a conta criada (confirmação do e-mail ou cadastro pelo Google):
 * o pagamento, quando o backend diz que ele é necessário, ou o painel.
 */
export function destinoAposConfirmar(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return PAGAMENTO;
  const data = payload as {
    desiredPlan?: unknown;
    paymentRequired?: unknown;
    confirmation?: { desiredPlan?: unknown; paymentRequired?: unknown };
  };
  const plano = typeof data.desiredPlan === 'string'
    ? data.desiredPlan
    : typeof data.confirmation?.desiredPlan === 'string'
      ? data.confirmation.desiredPlan
      : null;
  const pagar = data.paymentRequired === true || data.confirmation?.paymentRequired === true;
  if (!pagar) return '/dashboard';
  const params = new URLSearchParams({ from: 'confirm' });
  if (plano) params.set('plan', plano);
  return `${PAGAMENTO}?${params.toString()}`;
}
