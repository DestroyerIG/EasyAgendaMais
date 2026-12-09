import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PAGINAS_DE_SEGMENTO } from '../conteudos';
import { metadataDoSegmento } from '../SegmentLandingPage';
import { rotaPermitePixel } from '@/lib/metaPixel';
import { isPublicAuthPath } from '@/lib/publicRoutes';
import { segmentoDaLanding } from '@/lib/onboarding';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
vi.mock('@/components/marketing/PricingPlansSection', () => ({ PricingPlansSection: () => null }));
vi.mock('@/components/marketing/PublicNavbar', () => ({ PublicNavbar: () => null }));
vi.mock('@/components/marketing/PublicFooter', () => ({ PublicFooter: () => null }));

const { SegmentLandingPage } = await import('../SegmentLandingPage');

const SRC = path.resolve(__dirname, '../../../..');
const PUBLIC = path.resolve(SRC, '../public');
const ler = (arquivo: string) => readFileSync(path.join(SRC, arquivo), 'utf-8');

describe.each(PAGINAS_DE_SEGMENTO)('página $caminho', (conteudo) => {
  it('tem rota, é pública e entra no pixel com consentimento', () => {
    expect(existsSync(path.join(SRC, 'app', conteudo.caminho, 'page.tsx'))).toBe(true);
    // Fora da lista pública, a página tentaria ler a sessão e geraria 401 no console.
    expect(isPublicAuthPath(conteudo.caminho)).toBe(true);
    expect(rotaPermitePixel(conteudo.caminho)).toBe(true);
  });

  it('aparece no rodapé e no topo da página inicial', () => {
    expect(ler('components/marketing/PublicFooter.tsx')).toContain(`href: '${conteudo.caminho}'`);
    expect(ler('components/marketing/landing/Hero.tsx')).toContain(`'${conteudo.caminho}'`);
  });

  it('leva ao cadastro já com o segmento escolhido', () => {
    expect(segmentoDaLanding(conteudo.segmento)).not.toBeNull();
    render(<SegmentLandingPage conteudo={conteudo} />);
    for (const link of screen.getAllByRole('link', { name: /Testar grátis|Experimentar grátis|Quero esse/ })) {
      expect(link).toHaveAttribute('href', `/cadastro?segmento=${conteudo.segmento}`);
    }
  });

  it('mostra título, dores, galeria e perguntas, com imagens que existem', () => {
    render(<SegmentLandingPage conteudo={conteudo} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(conteudo.hero.destaque);
    for (const dor of conteudo.dores.itens) expect(screen.getByText(dor.title)).toBeInTheDocument();
    for (const item of conteudo.galeria.itens) {
      expect(screen.getByRole('img', { name: item.alt })).toHaveAttribute('src', item.photo);
      expect(existsSync(path.join(PUBLIC, item.photo))).toBe(true);
    }
    for (const pergunta of conteudo.faq.itens) expect(screen.getByText(pergunta.question)).toBeInTheDocument();
  });

  it('publica dados estruturados com as perguntas frequentes', () => {
    const { container } = render(<SegmentLandingPage conteudo={conteudo} />);
    const json = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(json.mainEntity['@type']).toBe('FAQPage');
    expect(json.mainEntity.mainEntity).toHaveLength(conteudo.faq.itens.length);
  });

  it('tem título e descrição de busca no tamanho que o Google mostra', () => {
    const meta = metadataDoSegmento(conteudo);
    expect(meta.alternates?.canonical).toBe(conteudo.caminho);
    expect(conteudo.seo.title.length).toBeLessThanOrEqual(75);
    expect(conteudo.seo.description.length).toBeGreaterThanOrEqual(110);
    expect(conteudo.seo.description.length).toBeLessThanOrEqual(200);
  });
});

it('cada segmento tem uma página só', () => {
  const caminhos = PAGINAS_DE_SEGMENTO.map((p) => p.caminho);
  expect(new Set(caminhos).size).toBe(caminhos.length);
});
