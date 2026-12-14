import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

// O ID do pixel é decidido no next.config.js, durante o build. No EasyPanel o Dockerfile
// repassa o build arg como ENV: sem o arg, a variável chega VAZIA (não ausente). Vazio
// não pode desligar o pixel em produção sem ninguém perceber.
const require = createRequire(import.meta.url);
const CAMINHO = require.resolve('../../next.config.js');
const PADRAO = '2166081767603206';

function idDoBuild(nodeEnv: string, valor: string | undefined): string {
  vi.stubEnv('NODE_ENV', nodeEnv);
  if (valor === undefined) delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  else vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', valor);
  delete require.cache[CAMINHO];
  return require(CAMINHO).env.NEXT_PUBLIC_META_PIXEL_ID;
}

afterEach(() => {
  vi.unstubAllEnvs();
  delete require.cache[CAMINHO];
});

describe('ID do pixel no build (next.config.js)', () => {
  it('em produção, sem a variável, usa o ID padrão', () => {
    expect(idDoBuild('production', undefined)).toBe(PADRAO);
  });

  it('em produção, com a variável vazia (build arg não passado no Docker), usa o ID padrão', () => {
    expect(idDoBuild('production', '')).toBe(PADRAO);
    expect(idDoBuild('production', '   ')).toBe(PADRAO);
  });

  it('em produção, "off" desliga o pixel', () => {
    expect(idDoBuild('production', 'off')).toBe('');
  });

  it('em produção, outro ID troca o pixel', () => {
    expect(idDoBuild('production', ' 123456789012345 ')).toBe('123456789012345');
  });

  it('fora de produção fica desligado, a menos que um ID seja passado', () => {
    expect(idDoBuild('development', undefined)).toBe('');
    expect(idDoBuild('development', '')).toBe('');
    expect(idDoBuild('development', '123456789012345')).toBe('123456789012345');
  });
});
