import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({
  candidatar: vi.fn(),
  candidatarComoDono: vi.fn(),
  apelidoDisponivel: vi.fn(),
  minha: vi.fn(),
}));
vi.mock('@/lib/embaixadores', async (orig) => ({
  ...(await orig<typeof import('@/lib/embaixadores')>()),
  embaixadoresApi: api,
}));

import { FormularioEmbaixador } from '../FormularioEmbaixador';

vi.setConfig({ testTimeout: 30000 });

function preencher() {
  const campo = (rotulo: RegExp, valor: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
  campo(/^nome/i, 'Ana Souza');
  campo(/whatsapp/i, '(11) 98888-7777');
  campo(/e-mail/i, 'ana@exemplo.com');
  campo(/^cidade/i, 'São Paulo');
  campo(/^uf/i, 'SP');
  campo(/perfil/i, 'influenciador');
  campo(/segmento/i, 'nail');
  campo(/como pretende divulgar/i, 'Vou postar stories semanais mostrando a agenda.');
  campo(/apelido/i, 'ana');
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.apelidoDisponivel.mockResolvedValue({ apelido: 'ana', disponivel: true });
  api.candidatar.mockResolvedValue({ id: 'x' });
  api.candidatarComoDono.mockResolvedValue({ id: 'x' });
});
afterEach(() => cleanup());

describe('FormularioEmbaixador', () => {
  it('não envia sem aceitar os termos', async () => {
    render(<FormularioEmbaixador modo="publico" />);
    preencher();
    fireEvent.click(screen.getByRole('button', { name: /enviar candidatura/i }));
    expect(await screen.findByText(/aceite os termos/i)).toBeInTheDocument();
    expect(api.candidatar).not.toHaveBeenCalled();
  });

  it('as regras do programa abrem em nova aba', () => {
    render(<FormularioEmbaixador modo="dono" />);
    const link = screen.getByRole('link', { name: /regras do programa/i });
    expect(link).toHaveAttribute('href', '/embaixadores#regras');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('avisa quando o apelido está em uso', async () => {
    api.apelidoDisponivel.mockResolvedValue({ apelido: 'ana', disponivel: false });
    render(<FormularioEmbaixador modo="publico" />);
    const campo = screen.getByLabelText(/apelido/i);
    fireEvent.change(campo, { target: { value: 'Ana' } });
    fireEvent.blur(campo);
    expect(await screen.findByText(/em uso/i)).toBeInTheDocument();
    expect(api.apelidoDisponivel).toHaveBeenCalledWith('Ana');
  });

  it('mostra a mensagem do backend em caso de erro', async () => {
    api.candidatar.mockRejectedValue(new Error('Já existe uma candidatura em análise com esse e-mail ou WhatsApp.'));
    render(<FormularioEmbaixador modo="publico" />);
    preencher();
    fireEvent.click(screen.getByLabelText(/li e aceito/i));
    fireEvent.click(screen.getByRole('button', { name: /enviar candidatura/i }));
    expect(await screen.findByText(/já existe uma candidatura em análise/i)).toBeInTheDocument();
  });

  it('envia e mostra a confirmação', async () => {
    const onEnviado = vi.fn();
    render(<FormularioEmbaixador modo="publico" onEnviado={onEnviado} />);
    preencher();
    fireEvent.click(screen.getByLabelText(/li e aceito/i));
    fireEvent.click(screen.getByRole('button', { name: /enviar candidatura/i }));
    expect(await screen.findByText(/recebemos sua candidatura/i)).toBeInTheDocument();
    expect(api.candidatar).toHaveBeenCalledWith(
      expect.objectContaining({ nome: 'Ana Souza', uf: 'SP', perfil: 'influenciador', aceitouTermos: true, site: '' }),
    );
    expect(onEnviado).toHaveBeenCalled();
  });

  it('no painel envia como dono e usa os valores iniciais', async () => {
    render(<FormularioEmbaixador modo="dono" valoresIniciais={{ nome: 'Bia Lima', email: 'bia@ex.com' }} />);
    expect(screen.getByLabelText(/^nome/i)).toHaveValue('Bia Lima');
    preencher();
    fireEvent.click(screen.getByLabelText(/li e aceito/i));
    fireEvent.click(screen.getByRole('button', { name: /enviar candidatura/i }));
    await waitFor(() => expect(api.candidatarComoDono).toHaveBeenCalled());
    expect(api.candidatar).not.toHaveBeenCalled();
  });
});
