import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const usuario = vi.hoisted(() => ({ value: { role: 'tenant_admin' } as Record<string, unknown> }));
const minha = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: usuario.value }) }));
vi.mock('@/lib/embaixadores', () => ({ embaixadoresApi: { minha } }));

import { ConfiguracoesHub } from '../ConfiguracoesHub';

beforeEach(() => {
  usuario.value = { role: 'tenant_admin' };
  minha.mockReset();
});
afterEach(cleanup);

const item = () => screen.queryByRole('link', { name: /seja embaixador/i });

describe('Seja embaixador em Configurações', () => {
  it('a dona que não é embaixadora encontra o convite', async () => {
    minha.mockResolvedValue(null);
    render(<ConfiguracoesHub />);
    expect(await screen.findByRole('link', { name: /seja embaixador/i })).toHaveAttribute('href', '/embaixador');
  });

  it('quem já é embaixadora usa o menu: o item some', async () => {
    minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    render(<ConfiguracoesHub />);
    await waitFor(() => expect(item()).toBeNull());
  });

  it('a equipe não vê', () => {
    usuario.value = { role: 'employee' };
    render(<ConfiguracoesHub />);
    expect(item()).toBeNull();
  });
});
