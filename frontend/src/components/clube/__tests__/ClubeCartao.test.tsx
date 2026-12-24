import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as clube from '@/lib/clube';
import { PlanosModule } from '../PlanosModule';
import { AssinantesModule } from '../AssinantesModule';
import { AdesaoClube } from '../AdesaoClube';

// Clube no cartão com renovação automática: a chave do salão, a adesão e a lista de assinantes.
const showToast = vi.hoisted(() => vi.fn());
const usuario = vi.hoisted(() => ({ role: 'tenant_admin' }));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: usuario.role } }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,x') } }));
vi.mock('@/lib/clube', async (orig) => {
  const real = await orig<typeof import('@/lib/clube')>();
  return {
    ...real,
    clubeApi: {
      ofertas: vi.fn(), mudarStatus: vi.fn(), contratos: vi.fn(), cancelar: vi.fn(), reenviar: vi.fn(),
      confirmar: vi.fn(), doCliente: vi.fn(), exportarCsv: vi.fn(),
      configuracao: vi.fn(), salvarConfiguracao: vi.fn(), linkCartao: vi.fn(),
    },
    clubePublicoApi: { vitrine: vi.fn(), oferta: vi.fn(), aderir: vi.fn() },
  };
});

const contrato = (over: Partial<clube.Contrato> = {}): clube.Contrato => ({
  id: 'ct1', tipo: 'clube', status: 'ativo', origem: 'publico',
  oferta: { id: 'o1', nome: 'Clube Barba' },
  cliente: { id: 'c1', nome: 'Ana Lima', telefone: '83999990000' },
  preco: 89.9, valorSessao: 22.47, saldo: { restantes: 4, total: 4, usadas: 0 },
  cicloInicio: '2027-01-10', cicloFim: '2027-02-09', validoAte: null, cancelaEm: null,
  proximoVencimento: '2027-02-10', cobrancaPendente: null, ultimaForma: 'cartao_automatico', criadoEm: '2027-01-10T12:00:00Z',
  formaCobranca: 'cartao', assinaturaStatus: 'authorized', motivoRecusa: null,
  ...over,
});
const lista = (itens: clube.Contrato[]): clube.ListaContratos => ({
  itens, total: itens.length, pagina: 1, porPagina: 20,
  indicadores: { ativos: itens.length, receitaMensal: 89.9, emAtraso: 0, cancelam30dias: 0 },
});
const negocio = { nome: 'Barbearia Norte', slug: 'norte', logoUrl: null, brandColor: null };
const publica: clube.OfertaPublica = {
  id: 'o1', nome: 'Clube Barba', descricao: null, preco: 89.9, servicos: ['Barba'], beneficios: [],
  sessoesPorCiclo: 4, intervaloMinimoDias: 0, descontoExtrasPct: 0, valorSessao: 22.47,
};

const urlOriginal = window.location.href;
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  usuario.role = 'tenant_admin';
  assign = vi.fn();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign, search: '' } });
  vi.mocked(clube.clubeApi.ofertas).mockResolvedValue([]);
});
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: new URL(urlOriginal) });
});

describe('chave do cartão em Planos', () => {
  it('mostra a chave e salva', async () => {
    const user = userEvent.setup();
    vi.mocked(clube.clubeApi.configuracao).mockResolvedValue({ cartaoAutomatico: false, mercadoPagoConectado: true });
    vi.mocked(clube.clubeApi.salvarConfiguracao).mockResolvedValue({ cartaoAutomatico: true, mercadoPagoConectado: true });
    render(<PlanosModule />);
    const chave = await screen.findByRole('switch', { name: 'Cobrar no cartão com renovação automática' });
    expect(chave).toHaveAttribute('aria-checked', 'false');
    await user.click(chave);
    expect(clube.clubeApi.salvarConfiguracao).toHaveBeenCalledWith({ cartaoAutomatico: true });
    await waitFor(() => expect(chave).toHaveAttribute('aria-checked', 'true'));
  });

  it('sem Mercado Pago: pede para conectar em Recebimentos, sem a chave', async () => {
    vi.mocked(clube.clubeApi.configuracao).mockResolvedValue({ cartaoAutomatico: false, mercadoPagoConectado: false });
    render(<PlanosModule />);
    const link = await screen.findByRole('link', { name: /Conecte o Mercado Pago em Recebimentos/ });
    expect(link).toHaveAttribute('href', '/configuracoes/recebimentos');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('a funcionária não vê a chave', async () => {
    usuario.role = 'employee';
    vi.mocked(clube.clubeApi.configuracao).mockResolvedValue({ cartaoAutomatico: true, mercadoPagoConectado: true });
    render(<PlanosModule />);
    await screen.findByText('Clube e pacotes');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(clube.clubeApi.configuracao).not.toHaveBeenCalled();
  });
});

describe('adesão no cartão', () => {
  const preencher = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(await screen.findByPlaceholderText('Seu nome'), 'Ana Lima');
    await user.type(screen.getByPlaceholderText('Seu WhatsApp'), '83999990000');
    await user.click(screen.getByRole('checkbox'));
  };

  it('sem cartão aceito: não há escolha de forma', async () => {
    vi.mocked(clube.clubePublicoApi.oferta).mockResolvedValue({ negocio, oferta: publica, aceitaCartao: false });
    render(<AdesaoClube slug="norte" ofertaId="o1" />);
    await screen.findByPlaceholderText('Seu nome');
    expect(screen.queryByRole('radio', { name: /Cartão, renova sozinho/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assinar com Pix' })).toBeInTheDocument();
  });

  it('no cartão sem e-mail: "Informe seu e-mail"', async () => {
    const user = userEvent.setup();
    vi.mocked(clube.clubePublicoApi.oferta).mockResolvedValue({ negocio, oferta: publica, aceitaCartao: true });
    render(<AdesaoClube slug="norte" ofertaId="o1" />);
    await preencher(user);
    await user.click(screen.getByRole('radio', { name: /Cartão, renova sozinho/ }));
    expect(screen.getByText('Use este mesmo e-mail na página do Mercado Pago.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continuar para o cartão' }));
    expect(await screen.findByText('Informe seu e-mail')).toBeInTheDocument();
    expect(clube.clubePublicoApi.aderir).not.toHaveBeenCalled();
  });

  it('no cartão com e-mail: adere no cartão e vai para o Mercado Pago', async () => {
    const user = userEvent.setup();
    vi.mocked(clube.clubePublicoApi.oferta).mockResolvedValue({ negocio, oferta: publica, aceitaCartao: true });
    vi.mocked(clube.clubePublicoApi.aderir).mockResolvedValue({
      oferta: { id: 'o1', nome: 'Clube Barba' }, cobranca: { valor: 89.9, pixCopiaCola: null, vencimento: '2027-01-10' },
      repetida: false, checkoutUrl: 'https://mp/checkout/pre_1',
    });
    render(<AdesaoClube slug="norte" ofertaId="o1" />);
    await preencher(user);
    await user.click(screen.getByRole('radio', { name: /Cartão, renova sozinho/ }));
    await user.type(screen.getByLabelText('Seu e-mail'), 'ana@x.com');
    await user.click(screen.getByRole('button', { name: 'Continuar para o cartão' }));
    await waitFor(() => expect(clube.clubePublicoApi.aderir).toHaveBeenCalledWith('norte', 'o1', {
      nome: 'Ana Lima', telefone: '83999990000', consentimento: true, forma: 'cartao', email: 'ana@x.com',
    }));
    expect(assign).toHaveBeenCalledWith('https://mp/checkout/pre_1');
  });

  it('de volta do Mercado Pago: mostra que o clube ativa quando ele confirmar', async () => {
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign, search: '?cartao=voltou' } });
    vi.mocked(clube.clubePublicoApi.oferta).mockResolvedValue({ negocio, oferta: publica, aceitaCartao: true });
    render(<AdesaoClube slug="norte" ofertaId="o1" />);
    expect(await screen.findByText('Recebemos seu cadastro no cartão. Seu clube ativa assim que o Mercado Pago confirmar.')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Seu nome')).not.toBeInTheDocument();
  });
});

describe('assinantes no cartão', () => {
  it('mostra "Cartão automático" e a recusa do cartão', async () => {
    vi.mocked(clube.clubeApi.contratos).mockResolvedValue(lista([
      contrato(),
      contrato({ id: 'ct2', cliente: { id: 'c2', nome: 'Bia', telefone: '83988880000' }, status: 'em_atraso', motivoRecusa: 'cc_rejected_insufficient_amount' }),
    ]));
    render(<AssinantesModule />);
    expect(await screen.findAllByText('Cartão automático')).toHaveLength(2);
    expect(screen.getByText('Cartão recusado: saldo insuficiente')).toBeInTheDocument();
  });

  it('"Enviar link do cartão" pede o e-mail e chama o envio', async () => {
    const user = userEvent.setup();
    vi.mocked(clube.clubeApi.contratos).mockResolvedValue(lista([contrato({ formaCobranca: 'pix', ultimaForma: 'pix' })]));
    vi.mocked(clube.clubeApi.linkCartao).mockResolvedValue({ checkoutUrl: 'https://mp/checkout/pre_2', enviada: true });
    render(<AssinantesModule />);
    await user.click(await screen.findByRole('button', { name: 'Enviar link do cartão' }));
    await user.type(screen.getByLabelText('E-mail da cliente'), 'ana@x.com');
    await user.click(screen.getByRole('button', { name: 'Enviar pelo WhatsApp' }));
    await waitFor(() => expect(clube.clubeApi.linkCartao).toHaveBeenCalledWith('ct1', 'ana@x.com'));
    expect(showToast).toHaveBeenCalledWith('Link do cartão enviado pelo WhatsApp.', 'success');
  });

  it('em atraso: o modal avisa que o mês vencido fica no Pix', async () => {
    const user = userEvent.setup();
    vi.mocked(clube.clubeApi.contratos).mockResolvedValue(lista([contrato({
      formaCobranca: 'pix', ultimaForma: 'pix', status: 'em_atraso',
      cobrancaPendente: { id: 'cb1', competencia: '2027-01-10', valor: 89.9, vencimento: '2027-01-10', status: 'pendente',
        pixCopiaCola: 'x', forma: null, pagoEm: null, enviadoEm: null },
    })]));
    render(<AssinantesModule />);
    await user.click(await screen.findByRole('button', { name: 'Enviar link do cartão' }));
    expect(screen.getByText(/O mês em atraso continua no Pix; o cartão começa no próximo vencimento\./)).toBeInTheDocument();
  });

  it('a funcionária não vê "Enviar link do cartão"', async () => {
    usuario.role = 'employee';
    vi.mocked(clube.clubeApi.contratos).mockResolvedValue(lista([contrato()]));
    render(<AssinantesModule />);
    await screen.findByText('Ana Lima');
    expect(screen.queryByRole('button', { name: 'Enviar link do cartão' })).not.toBeInTheDocument();
  });
});
