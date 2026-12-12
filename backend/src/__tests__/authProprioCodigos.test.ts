import { vi, describe, it, expect, beforeEach } from 'vitest';

const authCodigo = vi.hoisted(() => ({
  updateMany: vi.fn(),
  create: vi.fn(),
  findUnique: vi.fn(),
}));
const prisma = vi.hoisted(() => ({
  authCodigo,
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
}));
vi.mock('../config/prisma.js', () => ({ prisma }));

const { codigosService } = await import('../modules/authProprio/codigos.service.js');
const { hashCodigo, codigoBemFormado, expiraEm, VALIDADE_MS, gerarCodigo } = await import(
  '../modules/authProprio/codigos.rules.js'
);

const AGORA = new Date('2026-12-12T12:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  authCodigo.updateMany.mockResolvedValue({ count: 0 });
  authCodigo.create.mockResolvedValue({});
});

describe('regras dos códigos', () => {
  it('gera código de 43 caracteres base64url, diferente a cada vez', () => {
    const a = gerarCodigo();
    const b = gerarCodigo();
    expect(codigoBemFormado(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  it('o hash é SHA-256 em hex (64 caracteres) e não contém o código', () => {
    const codigo = gerarCodigo();
    const hash = hashCodigo(codigo);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(codigo);
  });

  it('validade: senha 1 h, confirmação e troca de e-mail 24 h', () => {
    expect(VALIDADE_MS.redefinir_senha).toBe(60 * 60 * 1000);
    expect(expiraEm('confirmar_email', AGORA).toISOString()).toBe('2026-12-13T12:00:00.000Z');
    expect(expiraEm('trocar_email', AGORA).toISOString()).toBe('2026-12-13T12:00:00.000Z');
  });

  it.each([undefined, null, 123, '', 'curto', 'a'.repeat(44), 'a'.repeat(42) + '!'])(
    'recusa código mal formado: %s',
    (valor) => {
      expect(codigoBemFormado(valor)).toBe(false);
    }
  );
});

describe('codigosService.emitir', () => {
  it('redefinir_senha: invalida os anteriores do usuário e grava só o hash', async () => {
    const codigo = await codigosService.emitir({ tipo: 'redefinir_senha', userId: 'u1' }, AGORA);

    expect(codigoBemFormado(codigo)).toBe(true);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(authCodigo.updateMany).toHaveBeenCalledWith({
      where: { tipo: 'redefinir_senha', usadoEm: null, userId: 'u1' },
      data: { usadoEm: AGORA },
    });
    const gravado = authCodigo.create.mock.calls[0][0].data;
    expect(gravado).toEqual({
      tipo: 'redefinir_senha',
      userId: 'u1',
      email: null,
      tokenHash: hashCodigo(codigo),
      expiraEm: new Date('2026-12-12T13:00:00.000Z'),
    });
    expect(JSON.stringify(gravado)).not.toContain(codigo);
  });

  it('confirmar_email: vale pelo e-mail (normalizado), sem usuário', async () => {
    await codigosService.emitir({ tipo: 'confirmar_email', email: ' Dono@Ex.com ' }, AGORA);
    expect(authCodigo.updateMany).toHaveBeenCalledWith({
      where: { tipo: 'confirmar_email', usadoEm: null, email: 'dono@ex.com' },
      data: { usadoEm: AGORA },
    });
    expect(authCodigo.create.mock.calls[0][0].data).toMatchObject({ userId: null, email: 'dono@ex.com' });
  });

  it('trocar_email: guarda usuário e endereço novo, invalida pelo usuário', async () => {
    await codigosService.emitir({ tipo: 'trocar_email', userId: 'u1', email: 'novo@ex.com' }, AGORA);
    expect(authCodigo.updateMany.mock.calls[0][0].where).toEqual({ tipo: 'trocar_email', usadoEm: null, userId: 'u1' });
    expect(authCodigo.create.mock.calls[0][0].data).toMatchObject({ userId: 'u1', email: 'novo@ex.com' });
  });
});

describe('codigosService.anularDoUsuario', () => {
  it('marca como usados os pendentes do usuário naquele tipo', async () => {
    await codigosService.anularDoUsuario('u1', 'redefinir_senha', AGORA);
    expect(authCodigo.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', tipo: 'redefinir_senha', usadoEm: null },
      data: { usadoEm: AGORA },
    });
  });
});

describe('codigosService.consumir', () => {
  it('marca como usado só se for do tipo certo, não usado e dentro da validade', async () => {
    const codigo = gerarCodigo();
    authCodigo.updateMany.mockResolvedValue({ count: 1 });
    authCodigo.findUnique.mockResolvedValue({ userId: 'u1', email: null });

    const resultado = await codigosService.consumir(codigo, 'confirmar_email', AGORA);

    expect(resultado).toEqual({ userId: 'u1', email: null });
    expect(authCodigo.updateMany).toHaveBeenCalledWith({
      where: { tokenHash: hashCodigo(codigo), tipo: 'confirmar_email', usadoEm: null, expiraEm: { gt: AGORA } },
      data: { usadoEm: AGORA },
    });
  });

  it('devolve null quando o código já foi usado, venceu ou é de outro tipo', async () => {
    authCodigo.updateMany.mockResolvedValue({ count: 0 });
    expect(await codigosService.consumir(gerarCodigo(), 'redefinir_senha', AGORA)).toBeNull();
    expect(authCodigo.findUnique).not.toHaveBeenCalled();
  });

  it('nem consulta o banco com código mal formado', async () => {
    expect(await codigosService.consumir('lixo', 'redefinir_senha', AGORA)).toBeNull();
    expect(authCodigo.updateMany).not.toHaveBeenCalled();
  });
});
