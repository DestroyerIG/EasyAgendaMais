import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ minha: vi.fn(), candidatar: vi.fn(), candidatarComoDono: vi.fn(), apelidoDisponivel: vi.fn() }));
vi.mock('@/lib/embaixadores', () => ({ embaixadoresApi: api }));
const formulario = vi.hoisted(() => vi.fn());
vi.mock('../FormularioEmbaixador', () => ({
  FormularioEmbaixador: (props: { modo: string; valoresIniciais?: { nome?: string; email?: string } }) => {
    formulario(props);
    return <div data-testid="formulario" />;
  },
}));

import { CardEmbaixador } from '../CardEmbaixador';

vi.setConfig({ testTimeout: 30000 });

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));
afterEach(() => {
  cleanup();
  formulario.mockReset();
});

describe('CardEmbaixador', () => {
  it('sem candidatura convida e abre o formulário como dono', async () => {
    api.minha.mockResolvedValue(null);
    render(<CardEmbaixador nome="Bia Lima" email="bia@ex.com" />);
    fireEvent.click(await screen.findByRole('button', { name: /quero ser embaixador/i }));
    expect(await screen.findByTestId('formulario')).toBeInTheDocument();
    expect(formulario).toHaveBeenCalledWith(
      expect.objectContaining({ modo: 'dono', valoresIniciais: { nome: 'Bia Lima', email: 'bia@ex.com' } }),
    );
  });

  it('candidatura pendente mostra "em análise" sem botão', async () => {
    api.minha.mockResolvedValue({ status: 'pendente', apelido: 'bia' });
    render(<CardEmbaixador />);
    expect(await screen.findByText(/candidatura em análise/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /quero ser embaixador/i })).toBeNull();
  });

  it('aprovado mostra que é embaixador', async () => {
    api.minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    render(<CardEmbaixador />);
    expect(await screen.findByText(/você é embaixador/i)).toBeInTheDocument();
  });

  it('recusado pode tentar de novo', async () => {
    api.minha.mockResolvedValue({ status: 'recusado', apelido: 'bia' });
    render(<CardEmbaixador />);
    expect(await screen.findByRole('button', { name: /quero ser embaixador/i })).toBeInTheDocument();
  });

  it('erro ao carregar esconde o card', async () => {
    api.minha.mockRejectedValue(new Error('fora'));
    const { container } = render(<CardEmbaixador />);
    await waitFor(() => expect(api.minha).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
