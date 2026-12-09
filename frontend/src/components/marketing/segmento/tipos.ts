import type { SegmentKey } from '@/components/marketing/landing/heroSegments';

/** Conteúdo de uma página de venda por segmento (ex.: /barbearia, /nail-designers). */
export interface ConteudoSegmento {
  /** Caminho público da página, sem barra final. */
  caminho: string;
  /** Chave do segmento: liga o celular de exemplo e o ?segmento= do cadastro. */
  segmento: SegmentKey;
  seo: {
    title: string;
    description: string;
    keywords: string[];
  };
  hero: {
    selo: string;
    tituloAntes: string;
    destaque: string;
    tituloDepois: string;
    subtitulo: string;
  };
  dores: {
    eyebrow: string;
    title: string;
    subtitle: string;
    itens: Array<{
      icone: string;
      tag: string;
      title: string;
      description: string;
      solutionLabel: string;
      solutionText: string;
    }>;
  };
  galeria: {
    eyebrow: string;
    title: string;
    subtitle: string;
    selo: string;
    itens: Array<{ photo: string; alt: string; duration: string; title: string; price: number }>;
  };
  planos: { recomendacao: string; title: string; subtitle: string };
  faq: { title: string; subtitle: string; itens: Array<{ question: string; answer: string }> };
  ctaFinal: { eyebrow: string; title: string; text: string };
}
