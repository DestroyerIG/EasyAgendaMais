import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/siteUrl';
import { PAGINAS_DE_SEGMENTO } from '@/components/marketing/segmento/conteudos';
import { ARTIGOS } from '@/components/marketing/blog/artigos';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const paginas: Array<{ caminho: string; prioridade: number; atualizadoEm?: string }> = [
    { caminho: '', prioridade: 1 },
    ...PAGINAS_DE_SEGMENTO.map(({ caminho }) => ({ caminho, prioridade: 0.8 })),
    { caminho: '/blog', prioridade: 0.6 },
    ...ARTIGOS.map((artigo) => ({
      caminho: `/blog/${artigo.slug}`,
      prioridade: 0.6,
      atualizadoEm: artigo.atualizadoEm ?? artigo.publicadoEm,
    })),
    { caminho: '/cadastro', prioridade: 0.7 },
    { caminho: '/embaixadores', prioridade: 0.5 },
    { caminho: '/login', prioridade: 0.5 },
    { caminho: '/privacidade', prioridade: 0.3 },
    { caminho: '/termos', prioridade: 0.3 },
    { caminho: '/cookies', prioridade: 0.3 },
  ];
  return paginas.map(({ caminho, prioridade, atualizadoEm }) => ({
    url: `${base}${caminho}`,
    ...(atualizadoEm ? { lastModified: atualizadoEm } : {}),
    changeFrequency: 'monthly',
    priority: prioridade,
  }));
}
