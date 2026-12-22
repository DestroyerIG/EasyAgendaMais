import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SeletorCiclo } from '../SeletorCiclo';

describe('SeletorCiclo', () => {
  it('mostra Mensal e Anual, com o atual marcado', () => {
    render(<SeletorCiclo valor="mensal" onChange={() => {}} />);
    expect(screen.getByRole('radiogroup', { name: 'Forma de cobrança' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Mensal' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Anual · economize 20%' })).toHaveAttribute('aria-checked', 'false');
  });

  it('clique e setas trocam o ciclo', () => {
    const onChange = vi.fn();
    render(<SeletorCiclo valor="mensal" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Anual · economize 20%' }));
    expect(onChange).toHaveBeenLastCalledWith('anual');
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('anual');
  });
});
