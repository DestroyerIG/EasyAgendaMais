import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ minha: vi.fn(), painel: vi.fn(), aviso: vi.fn(), fecharAviso: vi.fn(), candidatar: vi.fn(), candidatarComoDono: vi.fn(), apelidoDisponivel: vi.fn() }));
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
    api.painel.mockResolvedValue({ cadastros: 4, pagantes: 5, ativos: 2, meta: 3, gratuidade: { situacao: 'inicial', fim: '2027-03-16T15:00:00.000Z' } });
    render(<CardEmbaixador />);
    expect(await screen.findByText(/você é embaixador/i)).toBeInTheDocument();
    expect(await screen.findByText('2 de 3 indicados ativos.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver meu painel' })).toHaveAttribute('href', '/embaixador');
  });

  it('aprovado sem meta mostra os totais', async () => {
    api.minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
    api.painel.mockResolvedValue({ cadastros: 1, pagantes: 0, ativos: 0, meta: 3, gratuidade: null });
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

  describe('na tela Hoje (dispensável)', () => {
    const fechar = () => screen.findByRole('button', { name: 'Fechar aviso' });
    beforeEach(() => {
      api.aviso.mockResolvedValue({ fechado: null });
      api.fecharAviso.mockResolvedValue(undefined);
      api.painel.mockResolvedValue(null);
    });

    it.each([
      [null, 'convite'],
      ['pendente', 'pendente'],
      ['recusado', 'recusado'],
      ['pausado', 'pausado'],
      ['encerrado', 'encerrado'],
    ])('situação %s: o X fecha e guarda na conta', async (status, situacao) => {
      api.minha.mockResolvedValue(status && { status, apelido: 'bia' });
      const { container } = render(<CardEmbaixador dispensavel />);
      const x = await fechar();
      expect(api.fecharAviso).not.toHaveBeenCalled();
      fireEvent.click(x);
      expect(api.fecharAviso).toHaveBeenCalledWith(situacao);
      expect(container.textContent).toBe('');
    });

    it('fechado não volta enquanto a situação for a mesma', async () => {
      api.minha.mockResolvedValue({ status: 'pendente', apelido: 'bia' });
      api.aviso.mockResolvedValue({ fechado: 'pendente' });
      const { container } = render(<CardEmbaixador dispensavel />);
      await waitFor(() => expect(api.aviso).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 20));
      expect(container.textContent).toBe('');
    });

    it('a situação mudou: o aviso volta', async () => {
      api.minha.mockResolvedValue({ status: 'encerrado', apelido: 'bia' });
      api.aviso.mockResolvedValue({ fechado: 'aprovado' });
      render(<CardEmbaixador dispensavel />);
      expect(await screen.findByText(/embaixador encerrada/i)).toBeInTheDocument();
    });

    it('aprovado aparece uma vez só: já fica guardado ao ser mostrado', async () => {
      api.minha.mockResolvedValue({ status: 'aprovado', apelido: 'bia' });
      const { container } = render(<CardEmbaixador dispensavel />);
      expect(await screen.findByText(/você é embaixador/i)).toBeInTheDocument();
      await waitFor(() => expect(api.fecharAviso).toHaveBeenCalledWith('aprovado'));
      fireEvent.click(await fechar());
      expect(container.textContent).toBe('');
    });

    it('falha ao guardar não traz o aviso de volta nesta visita', async () => {
      api.minha.mockResolvedValue(null);
      api.fecharAviso.mockRejectedValue(new Error('fora'));
      const { container } = render(<CardEmbaixador dispensavel />);
      fireEvent.click(await fechar());
      await new Promise((r) => setTimeout(r, 20));
      expect(container.textContent).toBe('');
    });
  });

  it('fora da tela Hoje não tem X nem consulta o aviso', async () => {
    api.minha.mockResolvedValue(null);
    render(<CardEmbaixador />);
    await screen.findByRole('button', { name: /quero ser embaixador/i });
    expect(screen.queryByRole('button', { name: 'Fechar aviso' })).toBeNull();
    expect(api.aviso).not.toHaveBeenCalled();
  });

  it('erro ao carregar esconde o card', async () => {
    api.minha.mockRejectedValue(new Error('fora'));
    const { container } = render(<CardEmbaixador />);
    await waitFor(() => expect(api.minha).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
