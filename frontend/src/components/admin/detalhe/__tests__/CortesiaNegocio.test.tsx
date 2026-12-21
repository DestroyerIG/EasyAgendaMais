import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CortesiaDetalhe } from '@/types/admin';
import { CortesiaNegocio } from '../CortesiaNegocio';

const cortesia = (extra: Partial<CortesiaDetalhe> = {}): CortesiaDetalhe => ({
  id: 'c1',
  plano: 'profissional',
  inicio: '2027-01-10T12:00:00.000Z',
  fim: '2027-04-10T12:00:00.000Z',
  motivo: 'Embaixadora aprovada',
  situacao: 'ativa',
  concedidaEm: '2026-12-14T12:00:00.000Z',
  concedidaPor: 'adm1',
  embaixador: { id: 'e1', nome: 'Ana Souza', apelido: 'ana-nails' },
  gratuidade: null,
  cobrancaAdiada: true,
  assinaturaCancelada: false,
  ...extra,
});

describe('CortesiaNegocio', () => {
  it('mostra plano, fim, motivo, embaixador e o que houve com a cobrança', () => {
    const c = cortesia();
    render(<CortesiaNegocio cortesia={{ atual: c, historico: [c] }} />);
    expect(screen.getByText('Equipe · até 10/04/2027')).toBeInTheDocument();
    expect(screen.getByText('Embaixadora aprovada')).toBeInTheDocument();
    expect(screen.getByText(/Ana Souza/)).toBeInTheDocument();
    expect(screen.getByText(/cobrança adiada/i)).toBeInTheDocument();
  });

  it('gratuidade automática e no prazo para repor', () => {
    const c = cortesia({ gratuidade: 'automatica' });
    const { rerender } = render(<CortesiaNegocio cortesia={{ atual: c, historico: [c] }} />);
    expect(screen.getByText('Equipe · grátis com indicados ativos')).toBeInTheDocument();
    const r = cortesia({ gratuidade: 'repor' });
    rerender(<CortesiaNegocio cortesia={{ atual: r, historico: [r] }} />);
    expect(screen.getByText('Equipe · repor indicados até 10/04/2027')).toBeInTheDocument();
  });

  it('sem prazo', () => {
    const c = cortesia({ fim: null, cobrancaAdiada: false, assinaturaCancelada: true });
    render(<CortesiaNegocio cortesia={{ atual: c, historico: [c] }} />);
    expect(screen.getByText('Equipe · sem prazo')).toBeInTheDocument();
    expect(screen.getByText(/assinatura cancelada/i)).toBeInTheDocument();
  });

  it('o histórico lista só as anteriores, com a situação', () => {
    const atual = cortesia({ id: 'c2' });
    const antiga = cortesia({ id: 'c1', situacao: 'renovada', motivo: 'Primeiro período' });
    render(<CortesiaNegocio cortesia={{ atual, historico: [atual, antiga] }} />);
    const itens = within(screen.getByRole('list', { name: 'Cortesias anteriores' })).getAllByRole('listitem');
    expect(itens).toHaveLength(1);
    expect(itens[0]).toHaveTextContent('Renovada');
    expect(itens[0]).toHaveTextContent('Primeiro período');
  });

  it('negócio que nunca teve cortesia não mostra o bloco', () => {
    const { container } = render(<CortesiaNegocio cortesia={{ atual: null, historico: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
