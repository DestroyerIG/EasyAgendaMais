import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const billing = vi.hoisted(() => ({
  getStatus: vi.fn(), getDescontoIndicacao: vi.fn(), validateCoupon: vi.fn(), createCheckoutSession: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'tenant_admin' }, loading: false, logout: vi.fn() }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/lib/conta', () => ({ contaApi: { estado: vi.fn().mockResolvedValue(null) } }));
vi.mock('@/lib/billing', () => ({ billingApi: billing }));
vi.mock('@/components/conta/CompletarDados', () => ({ CompletarDados: () => <p>completar dados</p> }));

import PagamentoPage from '../page';

beforeEach(() => {
  vi.clearAllMocks();
  billing.getDescontoIndicacao.mockResolvedValue(null);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('/pagamento com cadastro incompleto', () => {
  it('pede para completar os dados antes do Pix', async () => {
    billing.getStatus.mockResolvedValue({ subscriptionStatus: 'incomplete', paymentRequired: true, plan: 'basico', desiredPlan: 'basico' });
    render(<PagamentoPage />);
    await screen.findByRole('button', { name: 'Assinar com Cartão' });
    expect(screen.getByText('completar dados')).toBeInTheDocument();
  });
});
