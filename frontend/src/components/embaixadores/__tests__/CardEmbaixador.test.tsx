import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ minha: vi.fn(), painel: vi.fn(), candidatar: vi.fn(), candidatarComoDono: vi.fn(), apelidoDisponivel: vi.fn() }));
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

  it('aprovado mostra o progresso e leva ao painel', async () => {
    api.minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    api.painel.mockResolvedValue({ cadastros: 4, pagantes: 5, progresso: { pagantes: 2, meta: 3, encerrado: false } });
    render(<CardEmbaixador />);
    expect(await screen.findByText(/você é embaixador/i)).toBeInTheDocument();
    expect(await screen.findByText('2 de 3 pagantes no período da sua cortesia.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver meu painel' })).toHaveAttribute('href', '/embaixador');
  });

  it('aprovado sem meta mostra os totais', async () => {
    api.minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    api.painel.mockResolvedValue({ cadastros: 1, pagantes: 0, progresso: null });
    render(<CardEmbaixador />);
    expect(await screen.findByText('1 cadastro e 0 pagantes até agora.')).toBeInTheDocument();
  });

  it('aprovado com falha no progresso continua com o card e o link', async () => {
    api.minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    api.painel.mockRejectedValue(new Error('fora'));
    render(<CardEmbaixador />);
    expect(await screen.findByRole('link', { name: 'Ver meu painel' })).toBeInTheDocument();
    expect(screen.getByText(/seu link, seus resultados e o material/i)).toBeInTheDocument();
  });

  it('pausado fica como estava, sem consultar o progresso', async () => {
    api.minha.mockResolvedValue({ status: 'pausado', apelido: 'bia' });
    render(<CardEmbaixador />);
    expect(await screen.findByText(/participação de embaixador pausada/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver meu painel' })).toBeNull();
    expect(api.painel).not.toHaveBeenCalled();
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
