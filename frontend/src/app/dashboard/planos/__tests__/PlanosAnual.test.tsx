import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CatalogoPlanos, SubscriptionStatusResponse } from '@/lib/billing';

const api = vi.hoisted(() => ({
  getStatus: vi.fn(), getPlans: vi.fn(), getPaymentMethod: vi.fn(), getInvoices: vi.fn(),
  cancelSubscription: vi.fn(), reactivateSubscription: vi.fn(), cancelPlanChange: vi.fn(), getPixPaymentStatus: vi.fn(),
}));
const anual = vi.hoisted(() => ({ previa: vi.fn(), comprar: vi.fn(), situacao: vi.fn() }));
const showToast = vi.hoisted(() => vi.fn());
const refreshMe = vi.hoisted(() => vi.fn());

vi.mock('@/lib/billing', () => ({ billingApi: api }));
vi.mock('@/lib/anual', async (original) => ({ ...(await original<typeof import('@/lib/anual')>()), anualApi: anual }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { plan: 'profissional', businessName: 'Studio Aurora', role: 'tenant_admin', email: 'a@b.c' }, refreshMe }),
}));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/hooks/useDashboardBilling', () => ({ useDashboardBilling: () => ({ openBillingPortal: vi.fn(), portalLoading: false }) }));
vi.mock('@/components/marketing/PricingPlansSection', () => ({ PricingPlansSection: () => <div data-testid="checkout">checkout</div> }));
vi.mock('@/components/assinatura/ConviteCartao', () => ({ ConviteCartao: () => null }));
vi.mock('@/components/shell/SettingsTabs', () => ({ SettingsTabs: () => null }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/planos',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const { default: PlanosPage } = await import('../page');

const DIA = 24 * 60 * 60 * 1000;
const catalogo: CatalogoPlanos = {
  planos: [
    { id: 'basico', nome: 'Solo', preco: 49.9, precoAnual: 478.8, sobConsulta: false, limiteProfissionais: 1, publico: '', descricao: '', destaques: [], emBreve: [] },
    { id: 'profissional', nome: 'Equipe', preco: 99.9, precoAnual: 958.8, sobConsulta: false, limiteProfissionais: 5, publico: '', descricao: '', destaques: [], emBreve: [] },
    { id: 'premium', nome: 'Salão', preco: null, precoAnual: null, sobConsulta: true, limiteProfissionais: null, publico: '', descricao: '', destaques: [], emBreve: [] },
  ],
  matriz: [],
};
const fimEm = (dias: number) => new Date(Date.now() + dias * DIA).toISOString();
const dataBR = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

const status = (extra: Partial<SubscriptionStatusResponse> = {}): SubscriptionStatusResponse => ({
  plan: 'profissional', provider: 'asaas', paymentMethod: 'card', subscriptionStatus: 'active',
  currentPeriodStart: null, currentPeriodEnd: fimEm(200), nextDueDate: fimEm(200), cancelAtPeriodEnd: false, hasCustomer: true,
  planoAgendado: null, planoAgendadoEm: null, upgradePendente: null, profissionaisAtivas: 2, nomesProfissionais: ['Bruno', 'Carla'],
  ...extra,
});
const noAnual = (dias: number) => {
  const fim = fimEm(dias);
  return status({ ciclo: 'anual', currentPeriodEnd: fim, nextDueDate: fim, anual: { contratoId: 'c1', plano: 'profissional', fim, podeRenovar: dias <= 30 } });
};

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/planos');
  window.sessionStorage.clear();
  api.getPlans.mockResolvedValue(catalogo);
  api.getPaymentMethod.mockResolvedValue({ tipo: 'card', bandeira: 'VISA', final: '1234', urlFatura: null });
  api.getInvoices.mockResolvedValue({ anos: [], itens: [] });
  anual.previa.mockResolvedValue({
    finalidade: 'renovacao', valorTabela: 958.8, desconto: 0, origemDesconto: null, valorTotal: 958.8, parcelasMax: 12,
    inicio: fimEm(20), fim: fimEm(385), planoValeEm: fimEm(20),
  });
  anual.situacao.mockResolvedValue({ status: 'aguardando', inicio: null, fim: null });
  vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('Plano e cobrança no anual', () => {
  it('anual vigente: diz até quando vale, que não renova sozinho, e não oferece cancelar', async () => {
    const s = noAnual(200);
    api.getStatus.mockResolvedValue(s);
    render(<PlanosPage />);
    expect(await screen.findByText('Plano Equipe (Anual)')).toBeInTheDocument();
    expect(screen.getAllByText(`Seu plano vai até ${dataBR(s.anual!.fim)} e não renova sozinho.`).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Cancelar assinatura' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Próxima cobrança/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Débito automático/)).not.toBeInTheDocument();
    expect(screen.getByText(/958,80/)).toBeInTheDocument();
  });

  it('"Renovar" só aparece com 30 dias ou menos', async () => {
    api.getStatus.mockResolvedValue(noAnual(31));
    const { unmount } = render(<PlanosPage />);
    await screen.findByText('Plano Equipe (Anual)');
    expect(screen.queryByRole('button', { name: /Renovar/ })).not.toBeInTheDocument();
    unmount();

    api.getStatus.mockResolvedValue(noAnual(30));
    render(<PlanosPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Renovar/ }));
    expect(await screen.findByText('Vai até')).toBeInTheDocument();
    expect(anual.previa).toHaveBeenCalledWith(expect.objectContaining({ plan: 'profissional', finalidade: 'assinar' }));
  });

  it('volta do cartão (?anual=): espera a confirmação e pede para não pagar de novo', async () => {
    window.history.replaceState(null, '', '/planos?anual=c9');
    api.getStatus.mockResolvedValue(status());
    render(<PlanosPage />);
    expect(await screen.findByText(/Não pague de novo/)).toBeInTheDocument();
    await waitFor(() => expect(anual.situacao).toHaveBeenCalledWith('c9'));
  });

  it('mensal pago com a chave ligada: oferece mudar para o anual', async () => {
    api.getStatus.mockResolvedValue(status());
    render(<PlanosPage />);
    expect(await screen.findByRole('button', { name: 'Mudar para o anual' })).toBeInTheDocument();
  });

  it('chave desligada e mensal: nada de Anual', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', '');
    api.getStatus.mockResolvedValue(status());
    render(<PlanosPage />);
    await screen.findByText('Plano Equipe (Mensal)');
    expect(screen.queryByText(/anual/i)).not.toBeInTheDocument();
  });

  it('esperando o cartão: não oferece outra compra (sem planos, sem convite, sem "Mudar para o anual")', async () => {
    window.history.replaceState(null, '', '/planos?anual=c9');
    api.getStatus.mockResolvedValue(status({ subscriptionStatus: 'trialing', provider: null, paymentMethod: null }));
    render(<PlanosPage />);
    await screen.findByText(/Não pague de novo/);
    expect(screen.queryByTestId('checkout')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mudar para o anual' })).not.toBeInTheDocument();
  });

  it('anual no Pix: nada de cobrança mensal; plano menor na fila sem "Cancelar mudança"', async () => {
    const s = noAnual(200);
    api.getStatus.mockResolvedValue({ ...s, paymentMethod: 'pix', planoAgendado: 'basico', planoAgendadoEm: s.anual!.fim });
    api.getPaymentMethod.mockResolvedValue({ tipo: 'pix', cobrancaAberta: null });
    render(<PlanosPage />);
    await screen.findByText('Plano Equipe (Anual)');
    expect(screen.queryByText(/cobrança mensal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/A cobrança de cada mês/)).not.toBeInTheDocument();
    expect(screen.getByText(/Na renovação, seu plano passa a ser Solo/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar mudança' })).not.toBeInTheDocument();
  });

  it('anual no cartão: não oferece pagar a fatura com outro cartão', async () => {
    api.getStatus.mockResolvedValue(noAnual(200));
    api.getPaymentMethod.mockResolvedValue({ tipo: 'card', bandeira: 'VISA', final: '1234', urlFatura: 'https://asaas/i/anual' });
    render(<PlanosPage />);
    await screen.findByText('Plano Equipe (Anual)');
    expect(screen.queryByRole('button', { name: /outro cartão/ })).not.toBeInTheDocument();
  });
});
