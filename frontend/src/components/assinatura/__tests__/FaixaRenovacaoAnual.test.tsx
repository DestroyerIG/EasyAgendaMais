import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ getStatus: vi.fn() }));
const usuario = vi.hoisted(() => ({ role: 'tenant_admin' }));
const caminho = vi.hoisted(() => ({ atual: '/dashboard' }));
vi.mock('@/lib/billing', () => ({ billingApi: api }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: usuario.role } }) }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => caminho.atual,
}));

const { FaixaRenovacaoAnual } = await import('../FaixaRenovacaoAnual');

const DIA = 24 * 60 * 60 * 1000;
const comFimEm = (dias: number) => {
  const fim = new Date(Date.now() + dias * DIA - 60_000).toISOString();
  return { fim, status: { ciclo: 'anual', anual: { contratoId: 'c1', plano: 'profissional', fim, podeRenovar: dias <= 30 } } };
};
const dataBR = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

beforeEach(() => {
  vi.clearAllMocks();
  usuario.role = 'tenant_admin';
  caminho.atual = '/dashboard';
});

describe('FaixaRenovacaoAnual', () => {
  it('31 dias antes: não aparece', async () => {
    api.getStatus.mockResolvedValue(comFimEm(31).status);
    const { container } = render(<FaixaRenovacaoAnual />);
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('30 dias antes: aparece com a data e o link para Plano e cobrança', async () => {
    const { fim, status } = comFimEm(30);
    api.getStatus.mockResolvedValue(status);
    render(<FaixaRenovacaoAnual />);
    expect(await screen.findByText(new RegExp(`Seu plano anual vai até ${dataBR(fim)}`))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Renovar' })).toHaveAttribute('href', '/dashboard/planos');
  });

  it('o ano já acabou e pode renovar: aparece sem data', async () => {
    api.getStatus.mockResolvedValue({ ciclo: 'anual', anual: null });
    render(<FaixaRenovacaoAnual />);
    expect(await screen.findByText(/Seu plano anual terminou/)).toBeInTheDocument();
  });

  it('equipe sem papel de dona não vê nem consulta', () => {
    usuario.role = 'employee';
    const { container } = render(<FaixaRenovacaoAnual />);
    expect(container).toBeEmptyDOMElement();
    expect(api.getStatus).not.toHaveBeenCalled();
  });

  it('mensal ou falha na consulta: não aparece', async () => {
    api.getStatus.mockResolvedValue({ ciclo: 'mensal', anual: null });
    const { container, unmount } = render(<FaixaRenovacaoAnual />);
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    unmount();
    api.getStatus.mockRejectedValue(new Error('fora'));
    const outro = render(<FaixaRenovacaoAnual />);
    await waitFor(() => expect(api.getStatus).toHaveBeenCalledTimes(2));
    expect(outro.container).toBeEmptyDOMElement();
  });

  it('na própria tela de Plano e cobrança: não repete a faixa', async () => {
    caminho.atual = '/dashboard/planos';
    api.getStatus.mockResolvedValue(comFimEm(10).status);
    const { container } = render(<FaixaRenovacaoAnual />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('FaixaRenovacaoAnual no endereço curto', () => {
  it('em /planos (o endereço que o navegador mostra) também não repete a faixa', async () => {
    caminho.atual = '/planos';
    api.getStatus.mockResolvedValue(comFimEm(10).status);
    const { container } = render(<FaixaRenovacaoAnual />);
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
