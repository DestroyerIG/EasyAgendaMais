import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ painel: vi.fn(), minha: vi.fn() }));
vi.mock('@/lib/embaixadores', () => ({ embaixadoresApi: api }));
const usuario = vi.hoisted(() => ({ value: { role: 'tenant_admin', email: 'bia@ex.com' } as Record<string, unknown> }));
const replace = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: usuario.value, loading: false }) }));
const rota = vi.hoisted(() => ({ replace: (...a: unknown[]) => replace(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => rota }));

import EmbaixadorPage from '@/app/dashboard/embaixador/page';

vi.setConfig({ testTimeout: 30000 });

const painel = {
  status: 'aprovado', apelido: 'bia', link: 'https://site.test/?ref=bia', cadastros: 0, pagantes: 0,
  ativos: 0, meta: 3, gratuidade: null, descontoPercentual: 30, diasTolerancia: 30,
};

beforeEach(() => {
  api.painel.mockReset();
  api.minha.mockReset();
  replace.mockReset();
  usuario.value = { role: 'tenant_admin', email: 'bia@ex.com' };
});
afterEach(cleanup);

describe('página do embaixador', () => {
  it('embaixador vê o painel', async () => {
    api.painel.mockResolvedValue(painel);
    render(<EmbaixadorPage />);
    expect(await screen.findByRole('region', { name: 'Seu link e seu código' })).toBeInTheDocument();
  });

  it('no computador o título fica só para leitores de tela: a barra do topo já mostra', async () => {
    api.painel.mockResolvedValue(painel);
    render(<EmbaixadorPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Embaixador' })).toHaveClass('lg:sr-only');
    expect(screen.getByText('Acompanhe sua participação no programa de embaixadores.')).toBeInTheDocument();
  });

  it('pausado: nem o subtítulo fala em link ou material', async () => {
    api.painel.mockResolvedValue({ ...painel, status: 'pausado', apelido: null, link: null });
    const { container } = render(<EmbaixadorPage />);
    await screen.findByText(/sua participação está pausada/i);
    expect(container.querySelector('header')?.textContent).not.toMatch(/link|material/i);
  });

  it('quem não é embaixador vê o convite', async () => {
    api.painel.mockResolvedValue(null);
    api.minha.mockResolvedValue(null);
    render(<EmbaixadorPage />);
    expect(await screen.findByRole('button', { name: /quero ser embaixador/i })).toBeInTheDocument();
  });

  it('erro deixa tentar de novo', async () => {
    api.painel.mockRejectedValueOnce(new Error('fora')).mockResolvedValueOnce(painel);
    render(<EmbaixadorPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('region', { name: 'Seu link e seu código' })).toBeInTheDocument();
  });

  it('quem não é dona volta para o início sem consultar', async () => {
    usuario.value = { role: 'employee' };
    render(<EmbaixadorPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(api.painel).not.toHaveBeenCalled();
  });
});
