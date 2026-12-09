import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { PublicNavbar } from '@/components/marketing/PublicNavbar';
import { PublicFooter } from '@/components/marketing/PublicFooter';
import { ForcedLight } from '@/components/theme/ForcedLight';
import { Icon } from '@/components/ui';
import { artigosRelacionados } from './artigos';
import { CartaoDeArtigo } from './CartaoDeArtigo';
import { ancora, dataPorExtenso, minutosDeLeitura, trechosDoTexto } from './formatacao';
import type { Artigo, BlocoArtigo } from './tipos';

const PAGINAS_DE_SEGMENTO = [
  { rotulo: 'Barbearia', href: '/barbearia' },
  { rotulo: 'Salão de beleza', href: '/salao-de-beleza' },
  { rotulo: 'Estética', href: '/estetica' },
  { rotulo: 'Cílios e sobrancelhas', href: '/cilios-e-sobrancelhas' },
  { rotulo: 'Unhas', href: '/nail-designers' },
];

const caminhoDoArtigo = (artigo: Artigo) => `/blog/${artigo.slug}`;

/** Título, descrição, canonical e redes sociais do artigo. */
export function metadataDoArtigo(artigo: Artigo): Metadata {
  const { titulo: title, descricao: description } = artigo;
  return {
    title,
    description,
    alternates: { canonical: caminhoDoArtigo(artigo) },
    openGraph: {
      title,
      description,
      type: 'article',
      url: caminhoDoArtigo(artigo),
      publishedTime: artigo.publicadoEm,
      modifiedTime: artigo.atualizadoEm ?? artigo.publicadoEm,
      images: [{ url: artigo.capa.src, alt: artigo.capa.alt }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [artigo.capa.src] },
  };
}

/** Dados estruturados: artigo (BlogPosting) e trilha Início > Blog > artigo. */
export function dadosEstruturadosDoArtigo(artigo: Artigo, siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, '');
  const url = `${base}${caminhoDoArtigo(artigo)}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BlogPosting',
        headline: artigo.titulo,
        description: artigo.descricao,
        image: `${base}${artigo.capa.src}`,
        datePublished: artigo.publicadoEm,
        dateModified: artigo.atualizadoEm ?? artigo.publicadoEm,
        inLanguage: 'pt-BR',
        mainEntityOfPage: url,
        author: { '@type': 'Organization', name: 'EasyAgenda+', url: base },
        publisher: { '@id': `${base}/#organizacao` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Início', item: base },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${base}/blog` },
          { '@type': 'ListItem', position: 3, name: artigo.titulo, item: url },
        ],
      },
    ],
  };
}

function TextoRico({ texto }: { texto: string }) {
  return (
    <>
      {trechosDoTexto(texto).map((trecho, i) => {
        if (trecho.tipo === 'negrito') return <strong key={i} className="font-bold text-ink">{trecho.valor}</strong>;
        if (trecho.tipo === 'link') {
          return (
            <Link key={i} href={trecho.href} className="font-semibold text-brand-text underline underline-offset-2 hover:opacity-80">
              {trecho.valor}
            </Link>
          );
        }
        return <span key={i}>{trecho.valor}</span>;
      })}
    </>
  );
}

function Bloco({ bloco }: { bloco: BlocoArtigo }) {
  switch (bloco.tipo) {
    case 'h2':
      return (
        <h2 id={ancora(bloco.texto)} className="scroll-mt-24 pt-4 text-2xl font-extrabold leading-tight tracking-tight text-ink">
          {bloco.texto}
        </h2>
      );
    case 'h3':
      return <h3 className="pt-2 text-lg font-bold text-ink">{bloco.texto}</h3>;
    case 'p':
      return (
        <p className="text-base leading-relaxed text-ink/90 sm:text-[17px]">
          <TextoRico texto={bloco.texto} />
        </p>
      );
    case 'lista': {
      const Lista = bloco.numerada ? 'ol' : 'ul';
      return (
        <Lista className={['flex flex-col gap-2 pl-6 text-base leading-relaxed text-ink/90 sm:text-[17px]', bloco.numerada ? 'list-decimal' : 'list-disc'].join(' ')}>
          {bloco.itens.map((item) => (
            <li key={item}>
              <TextoRico texto={item} />
            </li>
          ))}
        </Lista>
      );
    }
    case 'modelo':
      return (
        <figure className="flex flex-col gap-2 rounded-card border border-line bg-surface-2 p-5">
          <figcaption className="flex items-center gap-2 text-sm font-bold text-whatsapp-text">
            <Icon name="chat" size={18} />
            {bloco.titulo}
          </figcaption>
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{bloco.texto}</p>
        </figure>
      );
    case 'destaque':
      return (
        <aside className="flex gap-3 rounded-card border-l-4 border-brand bg-brand/5 p-5 text-base leading-relaxed text-ink">
          <Icon name="lightbulb" size={22} className="mt-0.5 shrink-0 text-brand-text" />
          <p>
            <TextoRico texto={bloco.texto} />
          </p>
        </aside>
      );
    case 'produto':
      return (
        <aside className="flex flex-col gap-3 rounded-card border border-line bg-surface p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-brand-text">
            <Icon name="bolt" size={18} />
            {bloco.titulo}
          </div>
          <p className="text-[15px] leading-relaxed text-muted">{bloco.texto}</p>
          <Link
            href="/cadastro"
            className="inline-flex min-h-[44px] w-fit items-center justify-center rounded-2xl bg-brand px-6 py-3 text-sm font-bold text-on-brand shadow-md transition-opacity hover:opacity-90"
          >
            Testar 7 dias grátis
          </Link>
        </aside>
      );
  }
}

/** Página completa de um artigo do blog. */
export function ArtigoBlog({ artigo, siteUrl }: { artigo: Artigo; siteUrl: string }) {
  const subtitulos = artigo.blocos.flatMap((b) => (b.tipo === 'h2' ? [b.texto] : []));
  const relacionados = artigosRelacionados(artigo);
  const jsonLd = JSON.stringify(dadosEstruturadosDoArtigo(artigo, siteUrl)).replace(/</g, '\\u003c');

  return (
    <ForcedLight className="min-h-screen bg-bg text-ink">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <PublicNavbar />

      <main id="main-content">
        <article className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
          <nav aria-label="Trilha" className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
            <Link href="/" className="hover:text-ink">Início</Link>
            <Icon name="chevron_right" size={16} />
            <Link href="/blog" className="hover:text-ink">Blog</Link>
          </nav>

          <header className="flex flex-col gap-4">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-text">{artigo.categoria}</span>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl lg:text-[42px]">
              {artigo.titulo}
            </h1>
            <p className="text-lg text-muted">{artigo.resumo}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
              <time dateTime={artigo.publicadoEm}>{dataPorExtenso(artigo.publicadoEm)}</time>
              <span aria-hidden="true">·</span>
              <span>{minutosDeLeitura(artigo)} min de leitura</span>
            </div>
          </header>

          <div className="relative aspect-video w-full overflow-hidden rounded-card bg-surface-2">
            <Image
              src={artigo.capa.src}
              alt={artigo.capa.alt}
              fill
              priority
              sizes="(min-width: 768px) 720px, 100vw"
              className="object-cover"
            />
          </div>

          {subtitulos.length >= 3 && (
            <nav aria-label="Neste artigo" className="rounded-card border border-line bg-surface p-5">
              <span className="text-sm font-bold text-ink">Neste artigo</span>
              <ol className="mt-3 flex flex-col gap-1.5 text-sm">
                {subtitulos.map((texto) => (
                  <li key={texto}>
                    <a href={`#${ancora(texto)}`} className="text-muted hover:text-ink">{texto}</a>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          <div className="flex flex-col gap-5">
            {artigo.blocos.map((bloco, i) => (
              <Bloco key={i} bloco={bloco} />
            ))}
          </div>

          <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8">
            <h2 className="text-xl font-extrabold text-ink sm:text-2xl">Sua agenda organizada e com menos faltas</h2>
            <p className="text-base text-muted">
              Agendamento pelo link, sinal no Pix e lembretes no WhatsApp em um só lugar. Teste 7 dias grátis, sem cartão.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/cadastro"
                className="inline-flex min-h-[48px] items-center justify-center rounded-2xl bg-brand px-8 py-4 text-sm font-bold text-on-brand shadow-md transition-opacity hover:opacity-90"
              >
                Começar teste grátis
              </Link>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <span className="w-full text-sm font-semibold text-ink">Veja como funciona no seu negócio:</span>
              {PAGINAS_DE_SEGMENTO.map((pagina) => (
                <Link
                  key={pagina.href}
                  href={pagina.href}
                  className="rounded-full border border-line bg-bg px-3 py-1.5 text-sm text-muted hover:border-ink/40 hover:text-ink"
                >
                  {pagina.rotulo}
                </Link>
              ))}
            </div>
          </section>
        </article>

        {relacionados.length > 0 && (
          <section className="border-t border-line bg-surface py-12 sm:py-16">
            <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 sm:px-6">
              <h2 className="text-2xl font-extrabold tracking-tight text-ink">Leia também</h2>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {relacionados.map((outro) => (
                  <CartaoDeArtigo key={outro.slug} artigo={outro} />
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      <PublicFooter />
    </ForcedLight>
  );
}
