import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FaixaCortesia } from '../FaixaCortesia';

describe('FaixaCortesia', () => {
  it('avisa quantos dias faltam e o que acontece depois', () => {
    const { rerender } = render(<FaixaCortesia diasRestantes={5} cobrancaVolta />);
    expect(screen.getByText(/Sua cortesia termina em 5 dias/)).toBeInTheDocument();
    expect(screen.getByText(/a cobrança no cartão volta/i)).toBeInTheDocument();
    rerender(<FaixaCortesia diasRestantes={5} cobrancaVolta={false} />);
    expect(screen.getByText(/escolha um plano para continuar/i)).toBeInTheDocument();
    expect(screen.queryByText(/cartão/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver plano' })).toHaveAttribute('href', '/planos');
  });

  it('usa o singular com um dia', () => {
    render(<FaixaCortesia diasRestantes={1} />);
    expect(screen.getByText(/termina em 1 dia(?!s)/)).toBeInTheDocument();
  });

  it('só aparece nos últimos 7 dias', () => {
    const { container, rerender } = render(<FaixaCortesia diasRestantes={8} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<FaixaCortesia diasRestantes={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<FaixaCortesia diasRestantes={7} />);
    expect(container).not.toBeEmptyDOMElement();
  });

  it('faltando indicados, aparece o tempo todo com a data limite', () => {
    render(<FaixaCortesia diasRestantes={25} reporAte="2027-08-10T02:59:59.999Z" />);
    expect(screen.getByText(/Faltam indicados ativos/)).toBeInTheDocument();
    expect(screen.getByText(/até 09\/08\/2027/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver indicações' })).toHaveAttribute('href', '/embaixador');
  });
});
