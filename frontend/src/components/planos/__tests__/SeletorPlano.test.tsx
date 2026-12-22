import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SeletorPlano } from '../SeletorPlano';

describe('SeletorPlano', () => {
  it('mostra Solo, Equipe e Salão e marca o escolhido', () => {
    render(<SeletorPlano valor="profissional" onChange={vi.fn()} />);
    const grupo = screen.getByRole('radiogroup', { name: 'Plano' });
    expect(grupo).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Solo' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Equipe' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Salão' })).toHaveAttribute('aria-checked', 'false');
  });

  it('troca de plano ao clicar', () => {
    const onChange = vi.fn();
    render(<SeletorPlano valor="basico" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Salão' }));
    expect(onChange).toHaveBeenCalledWith('premium');
  });

  it('plano bloqueado fica desligado e diz o motivo', () => {
    const onChange = vi.fn();
    render(<SeletorPlano valor="profissional" onChange={onChange} bloqueio={{ basico: 'O Solo permite 1 profissional. Você tem 3 ativas.' }} />);
    const solo = screen.getByRole('radio', { name: 'Solo' });
    expect(solo).toBeDisabled();
    expect(screen.getByText('O Solo permite 1 profissional. Você tem 3 ativas.')).toBeInTheDocument();
    fireEvent.click(solo);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('travado: nenhum plano pode ser trocado', () => {
    render(<SeletorPlano valor="basico" onChange={vi.fn()} travado />);
    for (const nome of ['Solo', 'Equipe', 'Salão']) expect(screen.getByRole('radio', { name: nome })).toBeDisabled();
  });

  it('setas pulam o plano bloqueado', () => {
    const onChange = vi.fn();
    render(<SeletorPlano valor="profissional" onChange={onChange} bloqueio={{ basico: 'x' }} />);
    fireEvent.keyDown(screen.getByRole('radiogroup', { name: 'Plano' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('premium');
    fireEvent.keyDown(screen.getByRole('radiogroup', { name: 'Plano' }), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('premium');
  });
});
