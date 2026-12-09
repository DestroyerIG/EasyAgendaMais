import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ARTIGOS, artigoPorSlug, artigosRelacionados } from '../artigos';
import { ancora, dataPorExtenso, linksDoArtigo, trechosDoTexto } from '../formatacao';
import { rotaPermitePixel } from '@/lib/metaPixel';
import { isPublicAuthPath } from '@/lib/publicRoutes';
import sitemap from '@/app/sitemap';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
vi.mock('@/components/marketing/PublicNavbar', () => ({ PublicNavbar: () => null }));
vi.mock('@/components/marketing/PublicFooter', () => ({ PublicFooter: () => null }));

const { ArtigoBlog, metadataDoArtigo } = await import('../ArtigoBlog');

const SRC = path.resolve(__dirname, '../../../..');
const PUBLIC = path.resolve(SRC, '../public');
const SITE = 'https://www.easyagendamais.com.br';

/** Páginas para onde um artigo pode apontar: as do site e os outros artigos. */
const ROTAS_EXISTENTES = new Set([
  '/', '/cadastro', '/blog', '/barbearia', '/salao-de-beleza', '/estetica', '/cilios-e-sobrancelhas', '/nail-designers',
  ...ARTIGOS.map((a) => `/blog/${a.slug}`),
]);

describe('formatação', () => {
  it('lê negrito e links dentro do texto', () => {
    expect(trechosDoTexto('Use **sinal** e veja [o guia](/blog/x).')).toEqual([
      { tipo: 'texto', valor: 'Use ' },
      { tipo: 'negrito', valor: 'sinal' },
      { tipo: 'texto', valor: ' e veja ' },
      { tipo: 'link', valor: 'o guia', href: '/blog/x' },
      { tipo: 'texto', valor: '.' },
    ]);
  });

  it('escreve a data por extenso e cria âncoras sem acento nem número', () => {
    expect(dataPorExtenso('2026-12-09')).toBe('9 de dezembro de 2026');
    expect(ancora('1. Confirme o horário na véspera')).toBe('confirme-o-horario-na-vespera');
  });
});

describe('lista de artigos', () => {
  it('tem endereços únicos e acha cada artigo pelo endereço', () => {
    expect(new Set(ARTIGOS.map((a) => a.slug)).size).toBe(ARTIGOS.length);
    for (const artigo of ARTIGOS) expect(artigoPorSlug(artigo.slug)).toBe(artigo);
    expect(artigoPorSlug('nao-existe')).toBeUndefined();
  });

  it('sugere outros artigos, nunca o próprio', () => {
    for (const artigo of ARTIGOS) {
      const relacionados = artigosRelacionados(artigo);
      expect(relacionados.length).toBeGreaterThan(0);
      expect(relacionados).not.toContain(artigo);
    }
  });

  it('/blog e os artigos são públicos, entram no pixel com consentimento e no sitemap', () => {
    const urls = sitemap().map((p) => p.url);
    for (const caminho of ['/blog', ...ARTIGOS.map((a) => `/blog/${a.slug}`)]) {
      expect(isPublicAuthPath(caminho)).toBe(true);
      expect(rotaPermitePixel(caminho)).toBe(true);
      expect(urls.some((u) => u.endsWith(caminho))).toBe(true);
    }
  });

  it('o blog aparece no topo e no rodapé do site', () => {
    const ler = (arquivo: string) => readFileSync(path.join(SRC, arquivo), 'utf-8');
    expect(ler('components/marketing/PublicNavbar.tsx')).toContain("href: '/blog'");
    expect(ler('components/marketing/PublicFooter.tsx')).toContain("href: '/blog'");
  });
});

describe.each(ARTIGOS)('artigo $slug', (artigo) => {
  it('tem título e descrição no tamanho que o Google mostra', () => {
    expect(artigo.titulo.length).toBeLessThanOrEqual(70);
    expect(artigo.descricao.length).toBeGreaterThanOrEqual(110);
    expect(artigo.descricao.length).toBeLessThanOrEqual(165);
    expect(metadataDoArtigo(artigo).alternates?.canonical).toBe(`/blog/${artigo.slug}`);
  });

  it('tem capa que existe, subtítulos e chamada para o EasyAgenda+', () => {
    expect(existsSync(path.join(PUBLIC, artigo.capa.src))).toBe(true);
    expect(artigo.blocos.filter((b) => b.tipo === 'h2').length).toBeGreaterThanOrEqual(3);
    expect(artigo.blocos.some((b) => b.tipo === 'produto')).toBe(true);
  });

  it('só aponta para páginas que existem', () => {
    for (const link of linksDoArtigo(artigo)) expect(ROTAS_EXISTENTES, link).toContain(link);
  });

  it('mostra título, capa, subtítulos e dados estruturados do artigo', () => {
    const { container } = render(<ArtigoBlog artigo={artigo} siteUrl={SITE} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(artigo.titulo);
    expect(screen.getByRole('img', { name: artigo.capa.alt })).toHaveAttribute('src', artigo.capa.src);
    for (const bloco of artigo.blocos) {
      if (bloco.tipo === 'h2') expect(screen.getByRole('heading', { level: 2, name: bloco.texto })).toBeInTheDocument();
    }
    const json = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!);
    const post = json['@graph'].find((n: { '@type': string }) => n['@type'] === 'BlogPosting');
    expect(post.headline).toBe(artigo.titulo);
    expect(post.image).toBe(`${SITE}${artigo.capa.src}`);
    expect(post.mainEntityOfPage).toBe(`${SITE}/blog/${artigo.slug}`);
  });
});
