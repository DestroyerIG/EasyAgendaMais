import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContratoAnualAdmin, DetalheNegocio } from '@/types/admin';

const { showToast, post, patch } = vi.hoisted(() => ({ showToast: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/lib/api', () => ({ default: { post, patch } }));

import { AcoesSuperAdmin } from '../AcoesSuperAdmin';
import { CartoesNegocio } from '../CartoesNegocio';
import { ContratosAnuais } from '../ContratosAnuais';

const contrato = (extra: Partial<ContratoAnualAdmin> = {}): ContratoAnualAdmin => ({
  id: 'c1', plano: 'basico', finalidade: 'compra', status: 'pago', valorTotal: 478.8, forma: 'card', parcelas: 12,
  inicio: '2027-01-10T12:00:00.000Z', fim: '2028-01-10T12:00:00.000Z', pagoEm: '2027-01-08T12:00:00.000Z', alerta: null,
  estorno: { valor: 478.8, contratos: 1, dentroDoPrazo: true }, ...extra,
});
const negocio = { id: 't1', nome: 'Studio X', email: 'd@x.com', plano: 'premium', preco: 199.9, status: 'ativo', statusAssinatura: 'active' };
const motivo = (texto: string) => fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: texto } });

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: { contratos: ['c1'], valor: 478.8 } });
  patch.mockResolvedValue({ data: {} });
});

describe('ContratosAnuais', () => {
  it('some para quem nunca pagou um ano', () => {
    const { container } = render(<ContratosAnuais tenantId="t1" contratos={[]} onConcluido={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mostra plano, período, pagamento, prazo e o alerta com o que fazer', () => {
    render(<ContratosAnuais tenantId="t1" contratos={[contrato({ alerta: 'pagamento_duplicado' })]} onConcluido={vi.fn()} />);
    const item = within(screen.getByRole('listitem'));
    expect(item.getByText('Compra · Solo')).toBeInTheDocument();
    expect(item.getByText(/10\/01\/2027 a 10\/01\/2028/)).toBeInTheDocument();
    expect(item.getByText(/12x no cartão/)).toBeInTheDocument();
    expect(item.getByText('Dentro dos 7 dias')).toBeInTheDocument();
    expect(item.getByText(/Pagou duas vezes/)).toBeInTheDocument();
  });

  it('dentro do prazo: pede o estorno com o motivo', async () => {
    const onConcluido = vi.fn();
    render(<ContratosAnuais tenantId="t1" contratos={[contrato()]} onConcluido={onConcluido} />);
    fireEvent.click(screen.getByRole('button', { name: 'Estornar anual' }));
    motivo('Desistiu');
    fireEvent.click(screen.getByRole('button', { name: 'Pedir estorno' }));
    await waitFor(() => expect(onConcluido).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith('/admin/subscriptions/t1/anual/c1/estornar', { confirmation: 'CONFIRM', reason: 'Desistiu', foraDoPrazo: false });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Asaas'), 'success');
  });

  it('avisa do saldo e da autorização no Asaas antes e depois de pedir', async () => {
    render(<ContratosAnuais tenantId="t1" contratos={[contrato()]} onConcluido={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Estornar anual' }));
    const modal = within(screen.getByRole('dialog'));
    expect(modal.getByText(/saldo do Asaas precisa cobrir os R\$\s478,80/)).toBeInTheDocument();
    expect(modal.getByText(/autorize no Asaas, em eventos críticos/)).toBeInTheDocument();
    motivo('Desistiu');
    fireEvent.click(screen.getByRole('button', { name: 'Pedir estorno' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/Autorize no Asaas/), 'success'));
  });

  it('fora do prazo e com upgrade: avisa os dois antes de confirmar', async () => {
    render(<ContratosAnuais tenantId="t1" contratos={[contrato({ estorno: { valor: 878.8, contratos: 2, dentroDoPrazo: false } })]} onConcluido={vi.fn()} />);
    expect(screen.getByText('Fora dos 7 dias')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Estornar anual' }));
    const modal = within(screen.getByRole('dialog'));
    expect(modal.getByText(/878,80/)).toBeInTheDocument();
    expect(modal.getByText(/mudança de plano/)).toBeInTheDocument();
    expect(modal.getByText(/mais de 7 dias/)).toBeInTheDocument();
    motivo('Exceção');
    fireEvent.click(screen.getByRole('button', { name: 'Pedir estorno' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ foraDoPrazo: true })));
  });

  it('recusa do Asaas: mostra o motivo e recarrega, porque parte pode ter saído', async () => {
    const onConcluido = vi.fn();
    post.mockRejectedValue(new Error('falhou'));
    render(<ContratosAnuais tenantId="t1" contratos={[contrato()]} onConcluido={onConcluido} />);
    fireEvent.click(screen.getByRole('button', { name: 'Estornar anual' }));
    motivo('Desistiu');
    fireEvent.click(screen.getByRole('button', { name: 'Pedir estorno' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error'));
    expect(onConcluido).toHaveBeenCalled();
  });

  it('sem estorno possível: sem botão, e explica quando há um pagamento mais novo', () => {
    render(<ContratosAnuais tenantId="t1" contratos={[contrato({ estorno: null }), contrato({ id: 'c2', status: 'estornado', estorno: null })]} onConcluido={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Estornar anual' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Estorne primeiro o pagamento mais novo.')).toHaveLength(1);
    expect(screen.getByText('Estornado')).toBeInTheDocument();
  });
});

describe('anual nas outras partes do detalhe', () => {
  it('o cartão do plano mostra até quando vai o ano', () => {
    const detalhe = { negocio: { ...negocio, ciclo: 'anual', fimDoPeriodo: '2028-01-10T12:00:00.000Z' }, ltv: { total: 0, ciclos: 0, desde: null } };
    render(<CartoesNegocio detalhe={detalhe as unknown as DetalheNegocio} />);
    expect(screen.getByText('Anual · até 10/01/2028')).toBeInTheDocument();
  });

  it('define o valor anual do Salão', async () => {
    render(<AcoesSuperAdmin negocio={negocio as unknown as DetalheNegocio['negocio']} onConcluido={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Definir valor anual do Salão/ }));
    fireEvent.change(screen.getByLabelText(/Valor do ano/), { target: { value: '1999,90' } });
    expect(screen.getByText(/total dos 12 meses/i)).toBeInTheDocument();
    expect(screen.getByText(/166,66 por mês/)).toBeInTheDocument();
    motivo('Combinado');
    fireEvent.click(screen.getByRole('button', { name: 'Definir valor anual' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/admin/subscriptions/t1/valor-anual-salao', { confirmation: 'CONFIRM', reason: 'Combinado', valor: 1999.9 }));
  });
});
