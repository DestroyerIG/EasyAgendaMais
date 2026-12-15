import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CapturaIndicacao } from '../CapturaIndicacao';
import { CampoIndicacao } from '../CampoIndicacao';

const rota = vi.hoisted(() => ({ atual: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => rota.atual }));

const pedir = vi.fn();
const responder = (indicacao: unknown, ok = true) => pedir.mockResolvedValue({ ok, json: async () => ({ indicacao }) });

beforeEach(() => {
  pedir.mockReset();
  vi.stubGlobal('fetch', pedir);
  window.history.replaceState({}, '', '/');
  rota.atual = '/';
});
afterEach(() => vi.unstubAllGlobals());

function Tela({ aoMudar }: { aoMudar?: (v: string | undefined) => void }) {
  const [codigo, setCodigo] = useState<string | undefined>(undefined);
  return <CampoIndicacao id="campo" value={codigo} onChange={(v) => { setCodigo(v); aoMudar?.(v); }} />;
}

describe('CapturaIndicacao', () => {
  it('envia o ?ref nas páginas públicas', async () => {
    responder(null);
    window.history.replaceState({}, '', '/?ref=ana');
    render(<CapturaIndicacao />);
    await waitFor(() => expect(pedir).toHaveBeenCalledWith('/api/indicacao', expect.objectContaining({ method: 'POST', body: JSON.stringify({ apelido: 'ana' }) })));
  });
  it('ignora páginas de agendamento e visitas sem ?ref', () => {
    render(<CapturaIndicacao />);
    rota.atual = '/agendar/studio-ana';
    window.history.replaceState({}, '', '/agendar/studio-ana?ref=ana');
    render(<CapturaIndicacao />);
    expect(pedir).not.toHaveBeenCalled();
  });
});

describe('CampoIndicacao', () => {
  it('vem preenchido com a indicação do link', async () => {
    responder({ apelido: 'ana', nome: 'Ana' });
    render(<Tela />);
    expect(await screen.findByText(/Indicação de Ana/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Código de indicação/)).toHaveValue('ana');
  });
  it('sem indicação ou com falha, não informa valor nenhum', async () => {
    const aoMudar = vi.fn();
    pedir.mockRejectedValue(new Error('fora'));
    render(<Tela aoMudar={aoMudar} />);
    await waitFor(() => expect(pedir).toHaveBeenCalled());
    expect(aoMudar).not.toHaveBeenCalled();
  });
  it('código desconhecido avisa ao sair do campo', async () => {
    responder(null);
    render(<Tela />);
    const campo = screen.getByLabelText(/Código de indicação/);
    fireEvent.change(campo, { target: { value: 'xyz' } });
    fireEvent.blur(campo);
    expect(await screen.findByText(/Não encontramos esse código/)).toBeInTheDocument();
  });
  it('falha ao conferir não acusa o código de errado', async () => {
    responder(null, false);
    render(<Tela />);
    const campo = screen.getByLabelText(/Código de indicação/);
    fireEvent.change(campo, { target: { value: 'ana' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(pedir).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Não encontramos/)).not.toBeInTheDocument();
  });
  it('o que a pessoa digitou não é trocado pela resposta que chega depois', async () => {
    let soltar: (v: unknown) => void = () => undefined;
    pedir.mockReturnValueOnce(new Promise((r) => { soltar = r; }));
    render(<Tela />);
    const campo = screen.getByLabelText(/Código de indicação/);
    fireEvent.change(campo, { target: { value: 'bia' } });
    soltar({ ok: true, json: async () => ({ indicacao: { apelido: 'ana', nome: 'Ana' } }) });
    await new Promise((r) => setTimeout(r, 20));
    expect(campo).toHaveValue('bia');
  });
});
