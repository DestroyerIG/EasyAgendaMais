import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FaixaCortesia } from '../FaixaCortesia';

describe('FaixaCortesia', () => {
  it('avisa quantos dias faltam e o que acontece depois', () => {
    render(<FaixaCortesia diasRestantes={5} />);
    expect(screen.getByText(/Sua cortesia termina em 5 dias/)).toBeInTheDocument();
    expect(screen.getByText(/depois disso, a assinatura volta ao normal/i)).toBeInTheDocument();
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
});
