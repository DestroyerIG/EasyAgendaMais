import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const billing = vi.hoisted(() => ({
  getStatus: vi.fn(), getDescontoIndicacao: vi.fn(), validateCoupon: vi.fn(), createCheckoutSession: vi.fn(),
}));
const anual = vi.hoisted(() => ({ previa: vi.fn(), comprar: vi.fn(), situacao: vi.fn() }));
const rota = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
const busca = vi.hoisted(() => ({ atual: new URLSearchParams() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => rota, useSearchParams: () => busca.atual }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'tenant_admin' }, loading: false, logout: vi.fn() }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => toast }));
vi.mock('@/lib/conta', () => ({ contaApi: { estado: vi.fn().mockResolvedValue(null) } }));
vi.mock('@/lib/billing', () => ({ billingApi: billing }));
const perfil = vi.hoisted(() => ({ updateProfile: vi.fn() }));
vi.mock('@/lib/businessProfile', () => ({ businessProfileApi: perfil }));
vi.mock('@/lib/anual', async (original) => ({ ...(await original<typeof import('@/lib/anual')>()), anualApi: anual }));

import PagamentoPage from '../page';

const previa = {
  finalidade: 'compra', valorTabela: 958.8, desconto: 0, origemDesconto: null, valorTotal: 958.8, parcelasMax: 12,
  inicio: '2027-01-05T15:00:00.000Z', fim: '2028-01-05T15:00:00.000Z', planoValeEm: '2027-01-05T15:00:00.000Z',
};

const abrir = async (plano = 'profissional', extra: Record<string, unknown> = {}) => {
  billing.getStatus.mockResolvedValue({ subscriptionStatus: 'incomplete', paymentRequired: true, plan: plano, desiredPlan: plano, ...extra });
  render(<PagamentoPage />);
  await screen.findByText('Escolha a forma de pagamento');
};
const escolherAnual = () => fireEvent.click(screen.getByRole('radio', { name: 'Anual · economize 20%' }));

beforeEach(() => {
  vi.clearAllMocks();
  busca.atual = new URLSearchParams();
  window.sessionStorage.clear();
  billing.getDescontoIndicacao.mockResolvedValue(null);
  anual.previa.mockResolvedValue(previa);
  anual.situacao.mockResolvedValue({ status: 'aguardando', inicio: null, fim: null });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('/pagamento com o plano anual', () => {
  it('chave desligada: nenhum texto de Anual', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLANO_ANUAL_ATIVO', '');
    await abrir();
    expect(screen.queryByText(/Anual/)).not.toBeInTheDocument();
    expect(anual.previa).not.toHaveBeenCalled();
  });

  it('abre em Mensal; no Anual mostra o valor por mês, o total do ano e as formas', async () => {
    await abrir();
    expect(screen.getByRole('radio', { name: 'Mensal' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Assinar com Cartão' })).toBeInTheDocument();
    escolherAnual();
    expect(screen.getByText(/79,90/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?958,80 por ano/)).toBeInTheDocument();
    expect(screen.getByText('Pix ou até 12x')).toBeInTheDocument();
  });

  it('?ciclo=anual abre no Anual', async () => {
    busca.atual = new URLSearchParams('ciclo=anual');
    await abrir();
    expect(screen.getByRole('radio', { name: 'Anual · economize 20%' })).toHaveAttribute('aria-checked', 'true');
  });

  it('o resumo mostra desconto, início e fim antes de pagar', async () => {
    anual.previa.mockResolvedValue({ ...previa, desconto: 29.97, origemDesconto: 'indicacao', valorTotal: 928.83 });
    await abrir();
    escolherAnual();
    expect(await screen.findByText('Desconto da indicação')).toBeInTheDocument();
    expect(screen.getByText(/29,97/)).toBeInTheDocument();
    expect(screen.getByText(/928,83/)).toBeInTheDocument();
    expect(screen.getByText('05/01/2027')).toBeInTheDocument();
    expect(screen.getByText('05/01/2028')).toBeInTheDocument();
    expect(anual.previa).toHaveBeenCalledWith(expect.objectContaining({ plan: 'profissional', finalidade: 'assinar' }));
  });

  it('Pix: mostra o QR code e espera a confirmação', async () => {
    anual.comprar.mockResolvedValue({ contratoId: 'c1', valorTotal: 958.8, paymentId: 'pay_1', qrCode: 'QRBASE64', pixCopyPaste: '000201', expiresAt: null });
    await abrir();
    escolherAnual();
    fireEvent.click(await screen.findByRole('button', { name: /Pagar com Pix/ }));
    expect(await screen.findByAltText('QR Code do Pix')).toBeInTheDocument();
    expect(screen.getByText(/A tela atualiza sozinha/)).toBeInTheDocument();
    expect(anual.comprar).toHaveBeenCalledWith(expect.objectContaining({ plan: 'profissional', finalidade: 'assinar', paymentMethod: 'pix' }));
    await waitFor(() => expect(anual.situacao).toHaveBeenCalledWith('c1'));
  });

  it('Pix confirmado: libera e leva ao painel', async () => {
    anual.comprar.mockResolvedValue({ contratoId: 'c1', valorTotal: 958.8, paymentId: 'pay_1', qrCode: null, pixCopyPaste: '000201', expiresAt: null });
    anual.situacao.mockResolvedValue({ status: 'pago', inicio: previa.inicio, fim: previa.fim });
    await abrir();
    escolherAnual();
    fireEvent.click(await screen.findByRole('button', { name: /Pagar com Pix/ }));
    await waitFor(() => expect(rota.replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('cartão: vai ao checkout do Asaas e, na volta, espera sem oferecer pagar de novo', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    anual.comprar.mockResolvedValue({ contratoId: 'c2', valorTotal: 958.8, checkoutUrl: 'https://asaas/checkout/x' });
    await abrir();
    escolherAnual();
    fireEvent.click(await screen.findByRole('button', { name: /Cartão em até 12x/ }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://asaas/checkout/x'));
    expect(window.sessionStorage.getItem('easyagendamais:anual-em-espera')).toBe('c2');
  });

  it('volta do cartão ainda processando: pede para não pagar de novo', async () => {
    window.sessionStorage.setItem('easyagendamais:anual-em-espera', 'c2');
    await abrir();
    expect(await screen.findByText(/Não pague de novo/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pagar com Pix/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assinar com Cartão' })).not.toBeInTheDocument();
    await waitFor(() => expect(anual.situacao).toHaveBeenCalledWith('c2'));
  });

  it('Salão sem valor anual: Falar com a gente', async () => {
    await abrir('premium', { valorSalao: 450, valorAnualSalao: null });
    escolherAnual();
    expect(screen.getByRole('link', { name: 'Falar com a gente' })).toBeInTheDocument();
    expect(anual.previa).not.toHaveBeenCalled();
  });
});

describe('/pagamento depois do cadastro pelo anual', () => {
  it('quem escolheu o Anual na página de preços chega no Anual', async () => {
    window.localStorage.setItem('easyagendamais:ciclo-escolhido', 'anual');
    await abrir();
    expect(screen.getByRole('radio', { name: 'Anual · economize 20%' })).toHaveAttribute('aria-checked', 'true');
    window.localStorage.clear();
  });
});

describe('/pagamento: saídas e travas do anual', () => {
  it('com o Pix do anual aberto, o seletor some (trocar de ciclo perderia o QR)', async () => {
    anual.comprar.mockResolvedValue({ contratoId: 'c1', valorTotal: 958.8, paymentId: 'pay_1', qrCode: null, pixCopyPaste: '000201', expiresAt: null });
    await abrir();
    escolherAnual();
    fireEvent.click(await screen.findByRole('button', { name: /Pagar com Pix/ }));
    await screen.findByText(/Aguardando o Pix/);
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('contrato guardado que não é deste negócio (404): volta às formas de pagamento', async () => {
    window.sessionStorage.setItem('easyagendamais:anual-em-espera', 'c-outro');
    anual.situacao.mockRejectedValue({ response: { status: 404 } });
    await abrir();
    expect(await screen.findByRole('button', { name: 'Assinar com Cartão' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem('easyagendamais:anual-em-espera')).toBeNull();
  });

  it('esperando há mais de 2 minutos: oferece escolher outra forma, para quem cancelou no Asaas', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      window.sessionStorage.setItem('easyagendamais:anual-em-espera', 'c2');
      await abrir();
      await screen.findByText(/Não pague de novo/);
      expect(screen.queryByRole('button', { name: 'Escolher outra forma de pagamento' })).not.toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(2 * 60 * 1000 + 5000);
      fireEvent.click(await screen.findByRole('button', { name: 'Escolher outra forma de pagamento' }));
      expect(await screen.findByRole('button', { name: 'Assinar com Cartão' })).toBeInTheDocument();
      expect(window.sessionStorage.getItem('easyagendamais:anual-em-espera')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Pix sem CPF/CNPJ: pede o documento e tenta de novo', async () => {
    const erro = { isAxiosError: true, response: { status: 400, data: { error: { code: 'CPF_CNPJ_REQUIRED', message: 'CPF/CNPJ obrigatório para pagamento via Pix.' } } } };
    anual.comprar
      .mockRejectedValueOnce(erro)
      .mockResolvedValueOnce({ contratoId: 'c1', valorTotal: 958.8, paymentId: 'pay_1', qrCode: null, pixCopyPaste: '000201', expiresAt: null });
    perfil.updateProfile.mockResolvedValue({ cpfCnpj: '52998224725' });
    await abrir();
    escolherAnual();
    fireEvent.click(await screen.findByRole('button', { name: /Pagar com Pix/ }));
    const campo = await screen.findByRole('textbox', { name: 'CPF/CNPJ' });
    fireEvent.change(campo, { target: { value: '529.982.247-25' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar e continuar|Salvar/ }));
    await waitFor(() => expect(perfil.updateProfile).toHaveBeenCalledWith('52998224725'));
    expect(await screen.findByText(/Aguardando o Pix/)).toBeInTheDocument();
    expect(anual.comprar).toHaveBeenCalledTimes(2);
  });
});
