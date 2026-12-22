import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { planoDoCatalogo } from '@/lib/planCatalog';

const usuario = vi.hoisted(() => ({ atual: null as null | Record<string, unknown> }));

const cobranca = vi.hoisted(() => ({ getDescontoIndicacao: vi.fn(), createCheckoutSession: vi.fn() }));
vi.mock('@/lib/billing', () => ({ billingApi: cobranca }));
vi.mock('@/lib/businessProfile', () => ({ businessProfileApi: { getProfile: async () => ({ cpfCnpj: '52998224725' }) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: usuario.atual }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const anual = vi.hoisted(() => ({ previa: vi.fn(), comprar: vi.fn(), situacao: vi.fn() }));
vi.mock('@/lib/anual', async (original) => ({ ...(await original<typeof import('@/lib/anual')>()), anualApi: anual }));

const { PricingPlansSection, recursosDoCartao } = await import('../PricingPlansSection');

describe('cards de preço', () => {
  it('Solo lista os destaques do catálogo', () => {
    expect(recursosDoCartao('basico')).toEqual(planoDoCatalogo('basico').destaques);
  });

  it('Equipe e Salão começam pelo plano anterior', () => {
    expect(recursosDoCartao('profissional')[0]).toBe('Tudo do Solo +');
    const salao = recursosDoCartao('premium');
    expect(salao[0]).toBe('Tudo do Equipe +');
    expect(salao[salao.length - 1]).toBe('Várias unidades (em breve)');
    for (const id of ['basico', 'profissional', 'premium'] as const) {
      expect(recursosDoCartao(id)).not.toContain('Suporte prioritário');
    }
  });

  it('card mostra a equipe pelo limite', () => {
    usuario.atual = null;
    render(<PricingPlansSection />);
    expect(screen.getByText('1 profissional')).toBeInTheDocument();
    expect(screen.getByText('Até 5 profissionais')).toBeInTheDocument();
    expect(screen.getByText('Profissionais ilimitadas')).toBeInTheDocument();
    expect(screen.getByText('Várias unidades (em breve)')).toBeInTheDocument();
  });

  it('com indicação, avisa nos planos e mostra o total antes de gerar o Pix', async () => {
    usuario.atual = { plan: 'basico', role: 'tenant_admin', email: 'a@b.c' };
    cobranca.getDescontoIndicacao.mockResolvedValueOnce({ nome: 'Ana', percentual: 30, planos: ['basico', 'profissional'] });
    render(<PricingPlansSection />);
    expect(await screen.findByText(/Indicação de Ana: 30%/)).toBeInTheDocument();
    const solo = screen.getByRole('heading', { name: 'Solo' }).closest('article')!;
    fireEvent.click(within(solo).getByRole('button', { name: 'Pagar com Pix' }));
    expect(await screen.findByText(/esta cobrança sai por R\$\s34,93/)).toBeInTheDocument();
  });

  it('plano atual continua marcado', () => {
    usuario.atual = { plan: 'profissional', role: 'tenant_admin', email: 'a@b.c' };
    render(<PricingPlansSection currentPlan="profissional" subscriptionStatus="active" />);
    const card = screen.getByRole('heading', { name: 'Equipe' }).closest('article')!;
    const botoes = within(card).getAllByRole('button', { name: 'Plano atual' });
    expect(botoes.length).toBeGreaterThan(0);
    for (const botao of botoes) expect(botao).toBeDisabled();
  });

  it('Salão sem valor combinado: "Sob consulta" e "Falar com a gente", sem checkout', () => {
    usuario.atual = null;
    render(<PricingPlansSection />);
    const card = screen.getByRole('heading', { name: 'Salão' }).closest('article')!;
    expect(within(card).getByText('Sob consulta')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Falar com a gente' })).toHaveAttribute('href', expect.stringMatching(/wa\.me/));
    expect(within(card).queryByText(/R\$/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/dias grátis/)).not.toBeInTheDocument();
    // Os planos com preço continuam mostrando o teste grátis.
    const equipe = screen.getByRole('heading', { name: 'Equipe' }).closest('article')!;
    expect(within(equipe).getAllByText(/7 dias grátis sem cartão/).length).toBeGreaterThan(0);
  });

  it('Salão com valor combinado: mostra o valor e o checkout', () => {
    usuario.atual = { plan: 'profissional', role: 'tenant_admin', email: 'a@b.c' };
    render(<PricingPlansSection valorSalao={450} />);
    const card = screen.getByRole('heading', { name: 'Salão' }).closest('article')!;
    expect(within(card).getByText(/R\$\s*450,00/)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /Cart/ })).toBeInTheDocument();
  });
});

describe('cards de preço com o plano anual', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    window.localStorage.clear();
  });
  const card = (nome: string) => screen.getByRole('heading', { name: nome }).closest('article')! as HTMLElement;

  it('chave desligada: igual a hoje, sem anual', () => {
    usuario.atual = null;
    render(<PricingPlansSection />);
    expect(screen.queryByText(/anual/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('no Mensal, cita o anual com o total do ano', () => {
    vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', 'true');
    usuario.atual = null;
    render(<PricingPlansSection />);
    expect(screen.getByRole('radio', { name: 'Mensal' })).toHaveAttribute('aria-checked', 'true');
    expect(within(card('Equipe')).getByText('ou R$ 79,90/mês no anual (R$ 958,80 por ano)')).toBeInTheDocument();
    expect(within(card('Salão')).queryByText(/no anual/)).not.toBeInTheDocument();
  });

  it('no Anual, valor por mês e total juntos; o cadastro leva o ciclo escolhido', () => {
    vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', 'true');
    usuario.atual = null;
    render(<PricingPlansSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anual · economize 20%' }));
    const equipe = card('Equipe');
    expect(within(equipe).getByText(/79,90/)).toBeInTheDocument();
    expect(within(equipe).getByText(/R\$\s?958,80 por ano/)).toBeInTheDocument();
    expect(within(equipe).getByText('Pix ou até 12x')).toBeInTheDocument();
    const cta = within(equipe).getByRole('link', { name: 'Testar grátis' });
    expect(cta).toHaveAttribute('href', '/cadastro?ciclo=anual');
    fireEvent.click(cta);
    expect(window.localStorage.getItem('easyagendamais:ciclo-escolhido')).toBe('anual');
    expect(within(card('Salão')).getByText('Sob consulta')).toBeInTheDocument();
  });

  it('logada, no Anual: assina pelo resumo do anual', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', 'true');
    usuario.atual = { plan: 'basico', role: 'tenant_admin', email: 'a@b.c' };
    anual.previa.mockResolvedValue({
      finalidade: 'compra', valorTabela: 958.8, desconto: 0, origemDesconto: null, valorTotal: 958.8, parcelasMax: 12,
      inicio: '2027-01-05T15:00:00.000Z', fim: '2028-01-05T15:00:00.000Z', planoValeEm: '2027-01-05T15:00:00.000Z',
    });
    render(<PricingPlansSection subscriptionStatus="trialing" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anual · economize 20%' }));
    fireEvent.click(within(card('Equipe')).getByRole('button', { name: 'Assinar o anual' }));
    expect(await screen.findByText('Vai até')).toBeInTheDocument();
    expect(anual.previa).toHaveBeenCalledWith(expect.objectContaining({ plan: 'profissional', finalidade: 'assinar' }));
  });
});
