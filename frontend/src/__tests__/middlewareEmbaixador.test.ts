import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { config, middleware } from '../middleware';

const pedir = (caminho: string, logada = true) =>
  middleware(new NextRequest(`https://site.test${caminho}`, { headers: logada ? { cookie: 'access_token=x' } : {} }));

describe('endereço do painel do embaixador', () => {
  it('/embaixador abre a página do painel', () => {
    expect(pedir('/embaixador').headers.get('x-middleware-rewrite')).toBe('https://site.test/dashboard/embaixador');
  });

  it('/dashboard/embaixador leva ao endereço curto', () => {
    expect(pedir('/dashboard/embaixador').headers.get('location')).toBe('https://site.test/embaixador');
  });

  it('sem login, vai para a entrada', () => {
    expect(pedir('/embaixador', false).headers.get('location')).toBe('https://site.test/login?next=%2Fembaixador');
  });

  it('a página pública /embaixadores continua aberta', () => {
    expect(config.matcher).toContain('/embaixador/:path*');
    const r = pedir('/embaixadores', false);
    expect(r.headers.get('location')).toBeNull();
    expect(r.headers.get('x-middleware-rewrite')).toBeNull();
  });
});
