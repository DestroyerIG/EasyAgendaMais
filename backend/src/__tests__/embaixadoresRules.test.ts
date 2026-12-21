import { describe, it, expect } from 'vitest';
import {
  apelidoValido,
  linkIndicacao,
  linkWhatsapp,
  normalizarApelido,
  proximoStatus,
  textoAvisoWhatsapp,
} from '../modules/embaixadores/embaixadores.rules.js';
import { CandidaturaSchema } from '../modules/embaixadores/embaixadores.types.js';

describe('normalizarApelido', () => {
  it('tira acentos, espaços e maiúsculas', () => {
    expect(normalizarApelido('João Silva')).toBe('joao-silva');
  });
  it('remove símbolos e hífens das pontas', () => {
    expect(normalizarApelido('--Ana__Nails!!')).toBe('ana-nails');
  });
  it('limita a 30 caracteres sem terminar em hífen', () => {
    const a = normalizarApelido('a'.repeat(29) + ' bc');
    expect(a.length).toBeLessThanOrEqual(30);
    expect(a.endsWith('-')).toBe(false);
  });
});

describe('apelidoValido', () => {
  it('exige de 3 a 30 caracteres', () => {
    expect(apelidoValido('ab')).toBe(false);
    expect(apelidoValido('abc')).toBe(true);
    expect(apelidoValido('a'.repeat(31))).toBe(false);
  });
  it('aceita hífen só no meio', () => {
    expect(apelidoValido('ana-nails')).toBe(true);
    expect(apelidoValido('-ana')).toBe(false);
    expect(apelidoValido('ana-')).toBe(false);
  });
});

describe('proximoStatus', () => {
  it('permite as transições do fluxo', () => {
    expect(proximoStatus('pendente', 'aprovar')).toBe('aprovado');
    expect(proximoStatus('pendente', 'recusar')).toBe('recusado');
    expect(proximoStatus('aprovado', 'pausar')).toBe('pausado');
    expect(proximoStatus('aprovado', 'encerrar')).toBe('encerrado');
    expect(proximoStatus('pausado', 'encerrar')).toBe('encerrado');
    expect(proximoStatus('pausado', 'reativar')).toBe('aprovado');
  });
  it('recusa o resto', () => {
    expect(proximoStatus('recusado', 'aprovar')).toBeNull();
    expect(proximoStatus('pendente', 'pausar')).toBeNull();
    expect(proximoStatus('encerrado', 'reativar')).toBeNull();
    expect(proximoStatus('aprovado', 'aprovar')).toBeNull();
  });
});

describe('aviso no WhatsApp', () => {
  it('monta o link wa.me com o DDI 55', () => {
    expect(linkWhatsapp('(11) 98888-7777', 'oi')).toBe('https://wa.me/5511988887777?text=oi');
  });
  it('não duplica o 55', () => {
    expect(linkWhatsapp('5511988887777', 'oi tudo')).toBe('https://wa.me/5511988887777?text=oi%20tudo');
  });
  it('aprovação traz o link, o código, os 3 ativos e os 30% do indicado', () => {
    const link = linkIndicacao('https://site.test', 'ana');
    expect(link).toBe('https://site.test/cadastro?ref=ana');
    const t = textoAvisoWhatsapp({ nome: 'Ana Souza', status: 'aprovado', link, apelido: 'ana' });
    expect(t).toContain('Olá, Ana!');
    expect(t).toContain(link);
    expect(t).toContain('código "ana"');
    expect(t).toContain('Com 3 indicados ativos, você não paga');
    expect(t).toContain('30 dias para repor');
    expect(t).not.toContain('a cada período');
    expect(t).toContain('30%');
    expect(t).toContain('"Embaixador"');
    expect(t).toContain('mesmo e-mail da candidatura');
  });
  it('recusa traz o motivo', () => {
    const t = textoAvisoWhatsapp({ nome: 'Ana', status: 'recusado', motivo: 'Perfil fora do setor' });
    expect(t).toContain('Perfil fora do setor');
  });
});

describe('CandidaturaSchema', () => {
  const base = {
    nome: 'Ana Souza',
    whatsapp: '(11) 98888-7777',
    email: 'ana@exemplo.com',
    cidade: 'São Paulo',
    uf: 'SP',
    perfil: 'influenciador',
    segmento: 'nail',
    planoDivulgacao: 'Vou postar stories semanais mostrando a agenda.',
    jaUsa: false,
    apelido: 'ana',
    aceitouTermos: true,
  };
  it('aceita uma candidatura completa e limpa o WhatsApp', () => {
    const r = CandidaturaSchema.parse(base);
    expect(r.whatsapp).toBe('11988887777');
  });
  it('exige aceite dos termos', () => {
    expect(CandidaturaSchema.safeParse({ ...base, aceitouTermos: false }).success).toBe(false);
  });
  it('rejeita UF inválida e plano curto', () => {
    expect(CandidaturaSchema.safeParse({ ...base, uf: 'São' }).success).toBe(false);
    expect(CandidaturaSchema.safeParse({ ...base, planoDivulgacao: 'curto' }).success).toBe(false);
  });
});
