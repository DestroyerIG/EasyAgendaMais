import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockPost = vi.fn();
const mockReplace = vi.fn();

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/lib/api', () => ({ default: { post: mockPost, get: vi.fn() } }));

const { ResetPasswordView } = await import('../ResetPasswordView');

const CODIGO = 'a'.repeat(43);

const preencher = (senha: string, confirmacao = senha) => {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: senha } });
  fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: confirmacao } });
  fireEvent.click(screen.getByRole('button', { name: /Salvar nova senha/ }));
};

describe('ResetPasswordView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, '', `/auth/redefinir-senha?codigo=${CODIGO}`);
  });

  /**
   * Mesma regressão de segurança do AuthForm: sem method="post", um clique antes da
   * hidratação do React cai no submit nativo do HTML (GET para a própria URL), vazando a
   * senha nova (e a confirmação) em texto puro na barra de endereço.
   */
  it('o formulário de nova senha usa method="post"', async () => {
    render(<ResetPasswordView />);
    const form = (await screen.findByRole('button', { name: /Salvar nova senha/ })).closest('form');
    expect(form).toHaveAttribute('method', 'post');
  });

  it('tira o código da barra de endereço e o envia com a senha nova', async () => {
    mockPost.mockResolvedValue({ data: {} });
    render(<ResetPasswordView />);
    await screen.findByRole('button', { name: /Salvar nova senha/ });
    expect(window.location.search).toBe('');

    preencher('NovaSenha123');

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/auth/redefinir-senha', { codigo: CODIGO, senha: 'NovaSenha123' }));
    expect(await screen.findByText('Senha atualizada com sucesso.')).toBeInTheDocument();
  });

  it('senhas diferentes: não envia e o formulário continua', async () => {
    render(<ResetPasswordView />);
    await screen.findByRole('button', { name: /Salvar nova senha/ });
    preencher('NovaSenha123', 'OutraSenha123');
    expect(await screen.findByText('As senhas não coincidem.')).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Salvar nova senha/ })).toBeInTheDocument();
  });

  it('código vencido: pede um link novo', async () => {
    mockPost.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { error: { code: 'CODIGO_INVALIDO', message: 'Link inválido' } } } });
    render(<ResetPasswordView />);
    await screen.findByRole('button', { name: /Salvar nova senha/ });
    preencher('NovaSenha123');
    expect(await screen.findByRole('link', { name: 'Solicitar novo link' })).toBeInTheDocument();
  });

  it('sem código no link: pede um link novo', async () => {
    window.history.pushState({}, '', '/auth/redefinir-senha');
    render(<ResetPasswordView />);
    expect(await screen.findByRole('link', { name: 'Solicitar novo link' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Salvar nova senha/ })).not.toBeInTheDocument();
  });
});
