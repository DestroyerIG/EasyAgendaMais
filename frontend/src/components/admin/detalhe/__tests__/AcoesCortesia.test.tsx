import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CortesiaDetalhe, DetalheNegocio } from '@/types/admin';

const { showToast, post } = vi.hoisted(() => ({ showToast: vi.fn(), post: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/lib/api', () => ({ default: { post } }));

import { AcoesSuperAdmin } from '../AcoesSuperAdmin';

const negocio = (extra = {}) => ({
  id: 't1', nome: 'Salão X', email: 'dona@x.com', plano: 'basico', status: 'ativo', statusAssinatura: 'active', ...extra,
}) as unknown as DetalheNegocio['negocio'];
const atual = { id: 'c1', plano: 'profissional', fim: '2027-04-10T12:00:00.000Z' } as CortesiaDetalhe;

const abrir = (nome: string) => fireEvent.click(screen.getByRole('button', { name: nome }));
const motivo = (t: string) => fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: t } });
const confirmar = (nome: string) => {
  const botoes = screen.getAllByRole('button', { name: nome });
  return botoes[botoes.length - 1]!;
};

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: {} });
});

describe('ações de cortesia', () => {
  it('concede com plano, prazo e motivo de 5 caracteres ou mais', async () => {
    const onConcluido = vi.fn();
    render(<AcoesSuperAdmin negocio={negocio()} cortesiaAtual={null} onConcluido={onConcluido} />);
    expect(screen.queryByRole('button', { name: 'Renovar cortesia' })).toBeNull();
    abrir('Conceder cortesia');
    fireEvent.change(screen.getByLabelText(/Plano/), { target: { value: 'profissional' } });
    fireEvent.change(screen.getByLabelText(/Prazo/), { target: { value: '3' } });
    motivo('abcd');
    expect(confirmar('Conceder cortesia')).toBeDisabled();
    motivo('Embaixadora aprovada');
    fireEvent.click(confirmar('Conceder cortesia'));
    await waitFor(() => expect(onConcluido).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith('/admin/tenants/t1/cortesia', {
      confirmation: 'CONFIRM', plano: 'profissional', prazoMeses: 3, reason: 'Embaixadora aprovada',
    });
  });

  it('oferece 1, 3, 6, 12 meses e sem prazo; sem prazo vai como null', async () => {
    render(<AcoesSuperAdmin negocio={negocio()} cortesiaAtual={null} onConcluido={vi.fn()} />);
    abrir('Conceder cortesia');
    const prazo = screen.getByLabelText(/Prazo/);
    expect([...prazo.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      '1 mês', '3 meses', '6 meses', '12 meses', 'Sem prazo',
    ]);
    fireEvent.change(prazo, { target: { value: 'sem_prazo' } });
    motivo('Parceria fixa');
    fireEvent.click(confirmar('Conceder cortesia'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0]![1].prazoMeses).toBeNull();
  });

  it('com cortesia atual: renova e encerra, sem conceder', async () => {
    render(<AcoesSuperAdmin negocio={negocio({ status: 'cortesia' })} cortesiaAtual={atual} onConcluido={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Conceder cortesia' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Encerrar cortesia' })).toBeInTheDocument();
    abrir('Renovar cortesia');
    fireEvent.change(screen.getByLabelText(/Prazo/), { target: { value: '6' } });
    motivo('Trouxe 3 pagantes');
    fireEvent.click(confirmar('Renovar cortesia'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/admin/tenants/t1/cortesia/renovar', {
      confirmation: 'CONFIRM', prazoMeses: 6, reason: 'Trouxe 3 pagantes',
    }));
  });

  it('encerrar manda só o motivo', async () => {
    render(<AcoesSuperAdmin negocio={negocio({ status: 'cortesia' })} cortesiaAtual={atual} onConcluido={vi.fn()} />);
    abrir('Encerrar cortesia');
    motivo('Saiu do programa');
    fireEvent.click(confirmar('Encerrar cortesia'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/admin/tenants/t1/cortesia/encerrar', {
      confirmation: 'CONFIRM', reason: 'Saiu do programa',
    }));
  });

  it('negócio bloqueado pelo admin não oferece conceder', () => {
    render(<AcoesSuperAdmin negocio={negocio({ status: 'bloqueado_admin' })} cortesiaAtual={null} onConcluido={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Conceder cortesia' })).toBeNull();
  });

  it('em cortesia não oferece mudar plano nem status, só cancelar a assinatura', () => {
    render(<AcoesSuperAdmin negocio={negocio({ status: 'cortesia' })} cortesiaAtual={atual} onConcluido={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Mudar plano' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mudar status' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancelar assinatura' })).toBeInTheDocument();
  });

  it('bloqueado durante a cortesia: precisa desbloquear antes de renovar ou encerrar', () => {
    render(<AcoesSuperAdmin negocio={negocio({ status: 'bloqueado_admin' })} cortesiaAtual={atual} onConcluido={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Renovar cortesia' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Encerrar cortesia' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Desbloquear acesso' })).toBeInTheDocument();
  });
});
