import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const billing = vi.hoisted(() => ({
  getStatus: vi.fn(), getDescontoIndicacao: vi.fn(), validateCoupon: vi.fn(), createCheckoutSession: vi.fn(),
}));
const rota = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => rota, useSearchParams: () => new URLSearchParams() }));
vi.mock('next/image', () => ({ default: () => null }));
const usuario = vi.hoisted(() => ({ user: { role: 'tenant_admin' }, loading: false, logout: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => usuario }));
vi.mock('@/components/Toast', () => ({ useToast: () => toast }));
vi.mock('@/lib/conta', () => ({ contaApi: { estado: vi.fn().mockResolvedValue(null) } }));
vi.mock('@/lib/billing', () => ({ billingApi: billing }));

import PagamentoPage from '../page';

const ana = { nome: 'Ana', percentual: 30, planos: ['basico', 'profissional'], cartaoNaSegunda: true };
const abrir = async (plano = 'basico') => {
  billing.getStatus.mockResolvedValue({ subscriptionStatus: 'incomplete', paymentRequired: true, plan: plano, desiredPlan: plano, valorSalao: 450 });
  render(<PagamentoPage />);
  await screen.findByRole('button', { name: 'Assinar com Cartão' });
};

beforeEach(() => {
  vi.clearAllMocks();
  billing.getDescontoIndicacao.mockResolvedValue(ana);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('/pagamento com indicação', () => {
  it('mostra o valor cheio riscado, o total e quem indicou', async () => {
    await abrir();
    expect(await screen.findByText(/34,93/)).toBeInTheDocument();
    expect(screen.getAllByText(/49,90/)[0]).toHaveClass('line-through');
    expect(screen.getByText(/Indicação de Ana/)).toBeInTheDocument();
  });
  it('fora do teste, avisa que no cartão o desconto entra na segunda mensalidade', async () => {
    await abrir();
    expect(await screen.findByText(/segunda mensalidade/)).toBeInTheDocument();
  });
  it('no teste, não fala em segunda mensalidade', async () => {
    billing.getDescontoIndicacao.mockResolvedValue({ ...ana, cartaoNaSegunda: false });
    await abrir();
    await screen.findByText(/Indicação de Ana/);
    expect(screen.queryByText(/segunda mensalidade/)).not.toBeInTheDocument();
  });
  it('cupom menor: avisa que o desconto da indicação vale no lugar', async () => {
    billing.validateCoupon.mockResolvedValue({ valid: true, discount: 14.97, finalAmount: 34.93, originalAmount: 49.9, indicacaoMaior: true });
    await abrir();
    await screen.findByText(/34,93/);
    fireEvent.change(screen.getByLabelText('Cupom de desconto'), { target: { value: 'DEZ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText(/desconto da indicação é maior/)).toBeInTheDocument();
  });
  it('cupom maior: some o aviso da indicação e vale o do cupom', async () => {
    billing.validateCoupon.mockResolvedValue({ valid: true, discount: 20, finalAmount: 29.9, originalAmount: 49.9, indicacaoMaior: false });
    await abrir();
    await screen.findByText(/34,93/);
    fireEvent.change(screen.getByLabelText('Cupom de desconto'), { target: { value: 'VINTE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText(/29,90/)).toBeInTheDocument();
    expect(screen.queryByText(/34,93/)).not.toBeInTheDocument();
  });
  it('Salão, sem indicação ou com falha: a tela não muda', async () => {
    await abrir('premium');
    expect(screen.queryByText(/Indicação de/)).not.toBeInTheDocument();
  });
  it('falha ao consultar não atrapalha o pagamento', async () => {
    billing.getDescontoIndicacao.mockRejectedValue(new Error('fora'));
    await abrir();
    await waitFor(() => expect(billing.getDescontoIndicacao).toHaveBeenCalled());
    expect(screen.queryByText(/Indicação de/)).not.toBeInTheDocument();
  });
});
