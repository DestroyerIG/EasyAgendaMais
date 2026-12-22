import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const billing = vi.hoisted(() => ({
  getStatus: vi.fn(), getDescontoIndicacao: vi.fn(), validateCoupon: vi.fn(), createCheckoutSession: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams('plan=basico') }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'tenant_admin' }, loading: false, logout: vi.fn() }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/lib/conta', () => ({ contaApi: { estado: vi.fn().mockResolvedValue(null) } }));
vi.mock('@/lib/billing', () => ({ billingApi: billing }));
vi.mock('@/components/conta/CompletarDados', () => ({ CompletarDados: () => null }));

import PagamentoPage from '../page';

const status = (extra: Record<string, unknown> = {}) => ({
  subscriptionStatus: 'incomplete', paymentRequired: true, plan: 'basico', desiredPlan: 'basico', profissionaisAtivas: 1, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  billing.getDescontoIndicacao.mockResolvedValue(null);
  billing.createCheckoutSession.mockResolvedValue({ paymentMethod: 'pix', paymentId: 'p1', qrCode: null, pixCopyPaste: '000201' });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('/pagamento: troca de plano', () => {
  it('troca do Solo para o Equipe e paga o Equipe', async () => {
    billing.getStatus.mockResolvedValue(status());
    render(<PagamentoPage />);
    await screen.findByRole('radiogroup', { name: 'Plano' });
    expect(screen.getByRole('radio', { name: 'Solo' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Equipe' }));
    expect(screen.getByRole('heading', { level: 2, name: /Equipe/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));
    await waitFor(() => expect(billing.createCheckoutSession).toHaveBeenCalledWith('profissional', 'pix', null));
  });

  it('com mais de 1 profissional ativa, o Solo fica desligado com o motivo', async () => {
    billing.getStatus.mockResolvedValue(status({ desiredPlan: 'profissional', plan: 'profissional', profissionaisAtivas: 3 }));
    render(<PagamentoPage />);
    await screen.findByRole('radiogroup', { name: 'Plano' });
    expect(screen.getByRole('radio', { name: 'Solo' })).toBeDisabled();
    expect(screen.getByText(/O Solo permite 1 profissional\. Você tem 3 ativas\./)).toBeInTheDocument();
  });

  it('com o Pix gerado, o plano não pode mais ser trocado', async () => {
    billing.getStatus.mockResolvedValue(status());
    render(<PagamentoPage />);
    await screen.findByRole('radiogroup', { name: 'Plano' });
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Equipe' })).toBeDisabled());
  });
});
