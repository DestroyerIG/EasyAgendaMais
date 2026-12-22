import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
const usuario = vi.hoisted(() => ({ user: { role: 'tenant_admin' } as { role: string } | null, refreshMe: vi.fn() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('@/lib/api', () => ({ default: api }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => usuario }));
vi.mock('@/components/Toast', () => ({ useToast: () => toast }));

import { CompletarDados, faltamDados } from '../CompletarDados';

const EMAIL = 'dona@x.com';
const completo = { businessName: 'Studio Bela', ownerName: 'Ana Souza', whatsapp: '83999998888', cpfCnpj: '52998224725', email: EMAIL };
const legado = { businessName: EMAIL, ownerName: EMAIL, whatsapp: '', cpfCnpj: '', email: EMAIL };

const abrir = async (perfil: Record<string, string>, aoSalvar = vi.fn()) => {
  api.get.mockResolvedValue({ data: perfil });
  render(<CompletarDados aoSalvar={aoSalvar} />);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/business/account-profile'));
  return aoSalvar;
};

beforeEach(() => {
  vi.clearAllMocks();
  usuario.user = { role: 'tenant_admin' };
  usuario.refreshMe.mockResolvedValue(null);
});

describe('faltamDados', () => {
  it('cadastro completo não pede nada', () => {
    expect(faltamDados(completo)).toBe(false);
  });
  it('nome igual ao e-mail, sem WhatsApp ou sem CPF pede', () => {
    expect(faltamDados(legado)).toBe(true);
    expect(faltamDados({ ...completo, ownerName: EMAIL })).toBe(true);
    expect(faltamDados({ ...completo, businessName: 'outra@y.com' })).toBe(true);
    expect(faltamDados({ ...completo, whatsapp: '' })).toBe(true);
    expect(faltamDados({ ...completo, cpfCnpj: '' })).toBe(true);
  });
});

describe('Complete seus dados', () => {
  it('cadastro completo: nada aparece', async () => {
    await abrir(completo);
    expect(screen.queryByRole('dialog', { name: 'Complete seus dados' })).not.toBeInTheDocument();
  });

  it('conta antiga: abre com os nomes vazios no lugar do e-mail, sem botão de fechar', async () => {
    await abrir(legado);
    expect(await screen.findByRole('dialog', { name: 'Complete seus dados' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nome do negócio/)).toHaveValue('');
    expect(screen.getByLabelText(/^Seu nome/)).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Fechar' })).not.toBeInTheDocument();
  });

  it('salva mantendo o e-mail e atualiza a sessão', async () => {
    api.put.mockResolvedValue({ data: completo });
    const aoSalvar = await abrir(legado);
    await screen.findByRole('dialog', { name: 'Complete seus dados' });
    fireEvent.change(screen.getByLabelText(/^Nome do negócio/), { target: { value: 'Studio Bela' } });
    fireEvent.change(screen.getByLabelText(/^Seu nome/), { target: { value: 'Ana Souza' } });
    fireEvent.change(screen.getByLabelText(/^WhatsApp/), { target: { value: '(83) 99999-8888' } });
    fireEvent.change(screen.getByLabelText(/^CPF ou CNPJ/), { target: { value: '529.982.247-25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e continuar' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/business/account-profile', completo));
    await waitFor(() => expect(aoSalvar).toHaveBeenCalled());
    expect(usuario.refreshMe).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Complete seus dados' })).not.toBeInTheDocument();
  });

  it('dados inválidos mostram o erro e não enviam', async () => {
    await abrir(legado);
    await screen.findByRole('dialog', { name: 'Complete seus dados' });
    fireEvent.change(screen.getByLabelText(/^Nome do negócio/), { target: { value: 'Studio Bela' } });
    fireEvent.change(screen.getByLabelText(/^Seu nome/), { target: { value: 'outra@y.com' } });
    fireEvent.change(screen.getByLabelText(/^WhatsApp/), { target: { value: '8399' } });
    fireEvent.change(screen.getByLabelText(/^CPF ou CNPJ/), { target: { value: '111.111.111-11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e continuar' }));
    expect(await screen.findByText('Informe o seu nome, não o e-mail.')).toBeInTheDocument();
    expect(screen.getByText('Informe um WhatsApp com DDD.')).toBeInTheDocument();
    expect(screen.getByText('Informe um CPF ou CNPJ válido.')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('falha ao salvar mostra a mensagem e mantém a janela', async () => {
    api.put.mockRejectedValue({ response: { data: { error: { message: 'Este e-mail já está em uso.' } } } });
    await abrir({ ...legado, businessName: 'Studio Bela', ownerName: 'Ana Souza', cpfCnpj: '52998224725' });
    await screen.findByRole('dialog', { name: 'Complete seus dados' });
    fireEvent.change(screen.getByLabelText(/^WhatsApp/), { target: { value: '83999998888' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar e continuar' }));
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith(expect.any(String), 'error'));
    expect(screen.getByRole('dialog', { name: 'Complete seus dados' })).toBeInTheDocument();
  });

  it('falha ao consultar não mostra nada', async () => {
    api.get.mockRejectedValue(new Error('fora'));
    render(<CompletarDados aoSalvar={vi.fn()} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: 'Complete seus dados' })).not.toBeInTheDocument();
  });

  it('quem não é a dona não consulta', () => {
    usuario.user = { role: 'professional' };
    render(<CompletarDados aoSalvar={vi.fn()} />);
    expect(api.get).not.toHaveBeenCalled();
  });
});
