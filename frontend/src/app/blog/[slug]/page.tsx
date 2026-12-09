import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ARTIGOS, artigoPorSlug } from '@/components/marketing/blog/artigos';
import { ArtigoBlog, metadataDoArtigo } from '@/components/marketing/blog/ArtigoBlog';
import { siteUrl } from '@/lib/siteUrl';

type Props = { params: Promise<{ slug: string }> };

// Só os artigos cadastrados existem; qualquer outro endereço em /blog/... dá 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return ARTIGOS.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const artigo = artigoPorSlug((await params).slug);
  return artigo ? metadataDoArtigo(artigo) : {};
}

export default async function ArtigoPage({ params }: Props) {
  const artigo = artigoPorSlug((await params).slug);
  if (!artigo) notFound();
  return <ArtigoBlog artigo={artigo} siteUrl={siteUrl()} />;
}
