import Link from 'next/link';
import Image from 'next/image';
import { dataPorExtenso, minutosDeLeitura } from './formatacao';
import type { Artigo } from './tipos';

/** Cartão de artigo usado na lista do blog e em "Leia também". */
export function CartaoDeArtigo({ artigo }: { artigo: Artigo }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-card border border-line bg-bg shadow-sm">
      <Link href={`/blog/${artigo.slug}`} className="flex h-full flex-col">
        <div className="relative aspect-video w-full bg-surface-2">
          <Image
            src={artigo.capa.src}
            alt={artigo.capa.alt}
            fill
            sizes="(min-width: 1024px) 400px, (min-width: 768px) 50vw, 100vw"
            className="object-cover"
          />
        </div>
        <div className="flex flex-1 flex-col gap-2 p-5">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-text">{artigo.categoria}</span>
          <h3 className="text-lg font-bold leading-snug text-ink group-hover:underline">{artigo.titulo}</h3>
          <p className="text-sm text-muted">{artigo.resumo}</p>
          <span className="mt-auto pt-2 text-xs text-muted">
            {dataPorExtenso(artigo.publicadoEm)} · {minutosDeLeitura(artigo)} min de leitura
          </span>
        </div>
      </Link>
    </article>
  );
}
