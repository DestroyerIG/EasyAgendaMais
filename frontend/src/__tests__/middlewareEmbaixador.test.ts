import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch as alcanca } from 'next/experimental/testing/server';
import { config, middleware } from '../middleware';

const pedir = (caminho: string, logada = true) =>
  middleware(new NextRequest(`https://site.test${caminho}`, { headers: logada ? { cookie: 'access_token=x' } : {} }));

describe('link de indicação do embaixador', () => {
  const destino = (caminho: string) => pedir(caminho, false).headers.get('location');

  it('link antigo, da página inicial, abre o cadastro com o código', () => {
    expect(destino('/?ref=ana')).toBe('https://site.test/cadastro?ref=ana');
  });

  it('mantém os outros parâmetros (campanha, plano)', () => {
    expect(destino('/?utm_source=insta&ref=ana')).toBe('https://site.test/cadastro?utm_source=insta&ref=ana');
  });

  it('página inicial sem código e cadastro com código seguem como estão', () => {
    expect(destino('/')).toBeNull();
    expect(destino('/?ref=')).toBeNull();
    expect(destino('/cadastro?ref=ana')).toBeNull();
  });

  it('na página inicial, só roda quando há ?ref', () => {
    expect(alcanca({ config, url: 'https://site.test/?ref=ana' })).toBe(true);
    expect(alcanca({ config, url: 'https://site.test/' })).toBe(false);
  });
});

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
