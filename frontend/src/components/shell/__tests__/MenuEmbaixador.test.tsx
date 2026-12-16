import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@/components/theme/ThemeProvider';

const caminho = vi.hoisted(() => ({ value: '/dashboard' }));
const usuario = vi.hoisted(() => ({ value: { businessName: 'Studio', plan: 'basico', role: 'tenant_admin' } as Record<string, unknown> }));
const minha = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => caminho.value,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: usuario.value, logout: vi.fn() }) }));
vi.mock('@/lib/conta', () => ({ contaApi: { estado: () => Promise.resolve({ tipo: 'ativa' }) } }));
vi.mock('@/lib/embaixadores', () => ({ embaixadoresApi: { minha } }));

const { AppShell } = await import('../AppShell');
vi.setConfig({ testTimeout: 30000 });

const abrir = () => render(<ThemeProvider><AppShell><p>conteúdo</p></AppShell></ThemeProvider>);
const menu = () => within(screen.getByRole('navigation', { name: 'Navegação principal' }));

beforeEach(() => {
  minha.mockReset();
  caminho.value = '/dashboard';
  usuario.value = { ...usuario.value, role: 'tenant_admin' };
});

describe('item Embaixador no menu', () => {
  it.each(['aprovado', 'pausado'])('%s vê o item na barra lateral e em Mais', async (status) => {
    minha.mockResolvedValue({ status, apelido: 'bia' });
    abrir();
    expect(await menu().findByRole('link', { name: 'Embaixador' })).toHaveAttribute('href', '/embaixador');
    const fim = ['Minha página', 'Embaixador', 'Configurações'];
    expect(menu().getAllByRole('link').slice(-3).map((l) => l.querySelector('span:last-child')?.textContent)).toEqual(fim);
    await userEvent.click(screen.getByRole('button', { name: /mais/i }));
    const links = within(await screen.findByRole('dialog')).getAllByRole('link').map((l) => l.textContent ?? '');
    const posicoes = fim.map((nome) => links.findIndex((t) => t.endsWith(nome)));
    expect(posicoes[0]).toBeGreaterThanOrEqual(0);
    expect(posicoes).toEqual([posicoes[0], posicoes[0] + 1, posicoes[0] + 2]);
  });

  it.each([null, { status: 'pendente', apelido: 'bia' }, { status: 'encerrado', apelido: 'bia' }])('%j não vê o item', async (c) => {
    minha.mockResolvedValue(c);
    abrir();
    await waitFor(() => expect(minha).toHaveBeenCalled());
    expect(menu().queryByRole('link', { name: 'Embaixador' })).toBeNull();
  });

  it('falha na consulta não mexe no resto do menu', async () => {
    minha.mockRejectedValue(new Error('fora'));
    abrir();
    await waitFor(() => expect(minha).toHaveBeenCalled());
    expect(menu().getAllByRole('link')).toHaveLength(9);
  });

  it('quem não é dona nem consulta', () => {
    usuario.value = { ...usuario.value, role: 'employee' };
    abrir();
    expect(minha).not.toHaveBeenCalled();
  });

  it('na página, marca o item e mostra o título', async () => {
    minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    caminho.value = '/embaixador';
    abrir();
    expect(await menu().findByRole('link', { name: 'Embaixador' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('banner').some((b) => within(b).queryByText('Embaixador'))).toBe(true);
  });
});
