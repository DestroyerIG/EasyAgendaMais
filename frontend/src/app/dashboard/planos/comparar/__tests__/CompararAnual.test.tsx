import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { CatalogoPlanos, SubscriptionStatusResponse } from '@/lib/billing';

const api = vi.hoisted(() => ({ getStatus: vi.fn(), getPlans: vi.fn(), previewPlanChange: vi.fn(), changePlan: vi.fn(), getPixPaymentStatus: vi.fn() }));
const anual = vi.hoisted(() => ({ previa: vi.fn(), comprar: vi.fn(), situacao: vi.fn() }));
const showToast = vi.hoisted(() => vi.fn());
const refreshMe = vi.hoisted(() => vi.fn());

vi.mock('@/lib/billing', () => ({ billingApi: api }));
vi.mock('@/lib/anual', async (original) => ({ ...(await original<typeof import('@/lib/anual')>()), anualApi: anual }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { plan: 'basico', businessName: 'Studio Aurora', role: 'tenant_admin', email: 'a@b.c' }, refreshMe }),
}));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/components/shell/SettingsTabs', () => ({ SettingsTabs: () => null }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const { default: CompararPlanosPage } = await import('../page');

const catalogo: CatalogoPlanos = {
  planos: [
    { id: 'basico', nome: 'Solo', preco: 49.9, precoAnual: 478.8, sobConsulta: false, limiteProfissionais: 1, publico: 'Autônomas', descricao: '', destaques: [], emBreve: [] },
    { id: 'profissional', nome: 'Equipe', preco: 99.9, precoAnual: 958.8, sobConsulta: false, limiteProfissionais: 5, publico: 'Estúdios', descricao: '', destaques: [], emBreve: [] },
    { id: 'premium', nome: 'Salão', preco: null, precoAnual: null, sobConsulta: true, limiteProfissionais: null, publico: 'Salões', descricao: '', destaques: [], emBreve: [] },
  ],
  matriz: [],
};
const fim = '2027-07-01T15:00:00.000Z';
const status = (extra: Partial<SubscriptionStatusResponse> = {}): SubscriptionStatusResponse => ({
  plan: 'basico', provider: 'asaas', paymentMethod: 'card', subscriptionStatus: 'active',
  currentPeriodStart: null, currentPeriodEnd: fim, cancelAtPeriodEnd: false, hasCustomer: true, planoAgendado: null, valorSalao: 450,
  ...extra,
});
const cartao = (nome: string) => screen.getByRole('heading', { name: nome, level: 3 }).closest('article') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  api.getPlans.mockResolvedValue(catalogo);
  anual.situacao.mockResolvedValue({ status: 'aguardando', inicio: null, fim: null });
  vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('Comparação com o anual', () => {
  it('abre em Mensal; no Anual mostra valor por mês, total, formas e economia', async () => {
    api.getStatus.mockResolvedValue(status());
    render(<CompararPlanosPage />);
    expect(await screen.findByRole('radio', { name: 'Mensal' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Anual · economize 20%' }));
    const equipe = cartao('Equipe');
    expect(within(equipe).getByText(/79,90/)).toBeInTheDocument();
    expect(within(equipe).getByText(/R\$\s?958,80 por ano/)).toBeInTheDocument();
    expect(within(equipe).getByText('Pix ou até 12x')).toBeInTheDocument();
    expect(within(equipe).getByText(/Economize R\$\s?240/)).toBeInTheDocument();
    expect(within(cartao('Salão')).getByRole('link', { name: 'Falar com a gente' })).toBeInTheDocument();
  });

  it('mensal escolhendo o anual: compra pelo resumo, com o plano escolhido', async () => {
    api.getStatus.mockResolvedValue(status());
    anual.previa.mockResolvedValue({
      finalidade: 'compra', valorTabela: 958.8, desconto: 0, origemDesconto: null, valorTotal: 958.8, parcelasMax: 12,
      inicio: fim, fim: '2028-07-01T15:00:00.000Z', planoValeEm: fim,
    });
    render(<CompararPlanosPage />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Anual · economize 20%' }));
    fireEvent.click(within(cartao('Equipe')).getByRole('button', { name: 'Assinar o anual Equipe' }));
    expect(await screen.findByText('Vai até')).toBeInTheDocument();
    expect(anual.previa).toHaveBeenCalledWith(expect.objectContaining({ plan: 'profissional', finalidade: 'assinar' }));
  });

  it('upgrade no meio do ano: mostra a diferença e a mesma data de fim', async () => {
    api.getStatus.mockResolvedValue(status({ ciclo: 'anual', anual: { contratoId: 'c1', plano: 'basico', fim, podeRenovar: false } }));
    anual.previa.mockResolvedValue({
      finalidade: 'upgrade', valorTabela: 239.34, desconto: 0, origemDesconto: null, valorTotal: 239.34, parcelasMax: 4,
      inicio: '2027-01-01T15:00:00.000Z', fim, planoValeEm: '2027-01-01T15:00:00.000Z',
    });
    render(<CompararPlanosPage />);
    expect(await screen.findByRole('button', { name: 'Plano atual (Anual)' })).toBeDisabled();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    fireEvent.click(within(cartao('Equipe')).getByRole('button', { name: 'Fazer upgrade para Equipe' }));
    expect(await screen.findByText('Diferença até o fim do seu ano')).toBeInTheDocument();
    expect(screen.getByText(/239,34/)).toBeInTheDocument();
    expect(screen.getByText('Seu plano continua até')).toBeInTheDocument();
    expect(screen.getByText('01/07/2027')).toBeInTheDocument();
    expect(anual.previa).toHaveBeenCalledWith(expect.objectContaining({ plan: 'profissional', finalidade: 'upgrade' }));
  });

  it('chave desligada: igual a hoje, sem Anual', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', '');
    api.getStatus.mockResolvedValue(status());
    render(<CompararPlanosPage />);
    await screen.findByRole('heading', { name: 'Equipe', level: 3 });
    expect(screen.queryByText(/Anual/)).not.toBeInTheDocument();
  });
});
