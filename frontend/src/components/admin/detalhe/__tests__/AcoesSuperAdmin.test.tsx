import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetalheNegocio } from '@/types/admin';

const { push, showToast, del } = vi.hoisted(() => ({ push: vi.fn(), showToast: vi.fn(), del: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast }) }));
// O cliente real já tira o envelope: response.data é o conteúdo de "data".
vi.mock('@/lib/api', () => ({ default: { delete: del } }));

import { AcoesSuperAdmin } from '../AcoesSuperAdmin';

const negocio = {
  id: 't1', nome: 'Salão X', email: 'dona@x.com', plano: 'pro', status: 'ativo', statusAssinatura: 'active',
} as unknown as DetalheNegocio['negocio'];

async function excluir() {
  render(<AcoesSuperAdmin negocio={negocio} onConcluido={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Excluir definitivamente/ }));
  const campos = screen.getAllByRole('textbox');
  for (const campo of campos) fireEvent.change(campo, { target: { value: 'dona@x.com' } });
  const botoes = screen.getAllByRole('button', { name: /Excluir definitivamente/ });
  fireEvent.click(botoes[botoes.length - 1]!);
  await waitFor(() => expect(showToast).toHaveBeenCalled());
}

describe('AcoesSuperAdmin: excluir definitivamente', () => {
  beforeEach(() => vi.clearAllMocks());

  it('exclui e volta para a lista', async () => {
    del.mockResolvedValue({ data: { tenantId: 't1', identidadesNaoApagadas: 0 } });
    await excluir();
    expect(del).toHaveBeenCalledWith('/admin/tenants/t1/definitivo', {
      data: expect.objectContaining({ confirmation: 'CONFIRM', email: 'dona@x.com' }),
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('está livre'), 'success');
    expect(push).toHaveBeenCalledWith('/admin/negocios');
  });

  it('avisa quando algum login ficou no Supabase', async () => {
    del.mockResolvedValue({ data: { tenantId: 't1', identidadesNaoApagadas: 1 } });
    await excluir();
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('1 login(s) não saíram'), 'success');
  });
});
