import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { conferirSenha, ehHashBcrypt, hashSenha, CUSTO_BCRYPT } from '../modules/authProprio/senha.js';

describe('senha do login próprio', () => {
  it('gera hash bcrypt com o custo definido e confere a senha certa', async () => {
    const hash = await hashSenha('Senha-forte-123');
    expect(ehHashBcrypt(hash)).toBe(true);
    expect(bcrypt.getRounds(hash)).toBe(CUSTO_BCRYPT);
    expect(await conferirSenha('Senha-forte-123', hash)).toBe(true);
  });

  it('recusa a senha errada', async () => {
    const hash = await hashSenha('Senha-forte-123');
    expect(await conferirSenha('senha-forte-123', hash)).toBe(false);
  });

  it('aceita hash $2a$ de custo 10, como os que vêm do Supabase', async () => {
    const hashDoSupabase = (await bcrypt.hash('senha-antiga', 10)).replace(/^\$2b\$/, '$2a$');
    expect(hashDoSupabase.startsWith('$2a$10$')).toBe(true);
    expect(await conferirSenha('senha-antiga', hashDoSupabase)).toBe(true);
  });

  it.each([
    ['sem hash', null],
    ['vazio', ''],
    ['marcador antigo do Supabase', 'supabase:00000000-0000-0000-0000-000000000000'],
    ['texto qualquer', 'nao-e-bcrypt'],
  ])('devolve false %s', async (_caso, hash) => {
    expect(await conferirSenha('qualquer', hash)).toBe(false);
  });

  it('ehHashBcrypt só aceita o formato completo', () => {
    expect(ehHashBcrypt('$2a$10$' + 'a'.repeat(53))).toBe(true);
    expect(ehHashBcrypt('$2a$10$' + 'a'.repeat(52))).toBe(false);
    expect(ehHashBcrypt('$2x$10$' + 'a'.repeat(53))).toBe(false);
    expect(ehHashBcrypt(undefined)).toBe(false);
  });
});
