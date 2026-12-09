import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { PublicNavbar } from '@/components/marketing/PublicNavbar';
import { PublicFooter } from '@/components/marketing/PublicFooter';
import { PricingPlansSection } from '@/components/marketing/PricingPlansSection';
import { ForcedLight } from '@/components/theme/ForcedLight';
import { Icon } from '@/components/ui';
import { HeroPhoneMockup } from '@/components/marketing/landing/HeroPhoneMockup';
import { SectionHeading } from '@/components/marketing/landing/SectionHeading';
import { segments } from '@/components/marketing/landing/heroSegments';
import { formatCurrency } from '@/lib/formatters';
import type { ConteudoSegmento } from './tipos';

/** Metadados de SEO da página do segmento (título, descrição, canonical e redes sociais). */
export function metadataDoSegmento(conteudo: ConteudoSegmento): Metadata {
  const { title, description, keywords } = conteudo.seo;
  return {
    title,
    description,
    keywords,
    alternates: { canonical: conteudo.caminho },
    openGraph: { title, description, type: 'website', url: conteudo.caminho },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** Dados estruturados (schema.org) da página: o Google entende que é a oferta de um software. */
function dadosEstruturados(conteudo: ConteudoSegmento) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: conteudo.seo.title,
    description: conteudo.seo.description,
    inLanguage: 'pt-BR',
    about: {
      '@type': 'SoftwareApplication',
      name: 'EasyAgenda+',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
    },
    mainEntity: {
      '@type': 'FAQPage',
      mainEntity: conteudo.faq.itens.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  };
}

/** Página de venda de um segmento: mesma estrutura para todos, conteúdo em conteudos.ts. */
export function SegmentLandingPage({ conteudo }: { conteudo: ConteudoSegmento }) {
  const { hero, dores, galeria, planos, faq, ctaFinal } = conteudo;
  const cadastro = `/cadastro?segmento=${conteudo.segmento}`;

  return (
    <ForcedLight className="min-h-screen bg-bg text-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(dadosEstruturados(conteudo)).replace(/</g, '\\u003c') }}
      />
      <PublicNavbar />

      <main id="main-content">
        {/* Hero */}
        <section className="overflow-hidden border-b border-line bg-surface pb-14 pt-8 sm:pb-16 sm:pt-12 lg:pb-20 lg:pt-14">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:items-start lg:gap-8 lg:px-8">
            <div className="flex flex-col gap-6 lg:col-span-7">
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold text-muted shadow-sm">
                <span className="h-2 w-2 rounded-full bg-brand" />
                {hero.selo}
              </div>

              <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl lg:text-[44px]">
                {hero.tituloAntes} <span className="text-brand-text">{hero.destaque}</span>
                {hero.tituloDepois}
              </h1>

              <p className="max-w-xl text-base text-muted sm:text-lg">{hero.subtitulo}</p>

              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <Link
                  href={cadastro}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-brand px-8 py-4 text-sm font-bold text-on-brand shadow-md transition-opacity hover:opacity-90"
                >
                  Testar grátis
                  <Icon name="arrow_forward" size={16} />
                </Link>
                <div className="flex items-center gap-2 text-muted">
                  <Icon name="verified_user" size={18} className="text-whatsapp" />
                  <span className="text-xs">Acesso imediato sem burocracia</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
                <div className="flex items-center gap-2">
                  <Icon name="check_circle" size={20} className="text-whatsapp" />
                  <span className="text-sm font-semibold">Sem taxa de adesão</span>
                </div>
                <div className="flex items-center gap-2">
                  <Icon name="check_circle" size={20} className="text-whatsapp" />
                  <span className="text-sm font-semibold">7 dias grátis sem cartão</span>
                </div>
                <div className="flex items-center gap-2">
                  <Icon name="check_circle" size={20} className="text-whatsapp" />
                  <span className="text-sm font-semibold">Não exige cartão de crédito</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <HeroPhoneMockup data={segments[conteudo.segmento]} />
            </div>
          </div>
        </section>

        {/* Dores específicas */}
        <section className="bg-bg py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading eyebrow={dores.eyebrow} title={dores.title} subtitle={dores.subtitle} />

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {dores.itens.map((pain) => (
                <article key={pain.title} className="flex flex-col justify-between gap-4 rounded-card border border-line bg-surface p-6 shadow-sm">
                  <div className="flex flex-col gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-danger/10 text-danger">
                      <Icon name={pain.icone} size={24} />
                    </div>
                    <span className="text-xs font-bold uppercase tracking-wide text-danger">{pain.tag}</span>
                    <h3 className="text-lg font-bold text-ink">{pain.title}</h3>
                    <p className="text-sm text-muted">{pain.description}</p>
                  </div>
                  <div className="rounded-xl bg-surface-2 p-4">
                    <div className="mb-1 flex items-center gap-2 text-sm font-bold text-whatsapp-text">
                      <Icon name="verified_user" size={18} />
                      {pain.solutionLabel}
                    </div>
                    <p className="text-sm text-muted">{pain.solutionText}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Galeria que agenda */}
        <section className="border-y border-line bg-surface py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <span className="text-xs font-bold uppercase tracking-widest text-brand-text">{galeria.eyebrow}</span>
                <h2 className="mt-1 text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-[32px] lg:text-[36px]">
                  {galeria.title}
                </h2>
                <p className="mt-2 text-base text-muted">{galeria.subtitle}</p>
              </div>
              <div className="flex w-fit items-center gap-2 rounded-lg bg-whatsapp/10 px-3.5 py-2 text-sm font-semibold text-whatsapp-text">
                <Icon name="image" size={20} />
                {galeria.selo}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {galeria.itens.map((item) => (
                <article key={item.title} className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-sm">
                  <div className="relative h-56 w-full bg-surface-2">
                    <Image src={item.photo} alt={item.alt} fill sizes="(min-width: 1024px) 33vw, 50vw" className="object-cover" />
                    <span className="absolute left-3 top-3 rounded-full bg-surface/95 px-2.5 py-1 text-xs font-bold text-ink shadow-sm">
                      {item.duration}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                    <div className="flex flex-col gap-2">
                      <h3 className="text-base font-bold text-ink">{item.title}</h3>
                      <p className="text-xl font-extrabold text-ink">{formatCurrency(item.price)}</p>
                      <div className="flex items-center gap-1.5 text-xs text-muted">
                        <Icon name="check_circle" size={16} className="text-whatsapp" />
                        Já inclui reserva e sinal Pix
                      </div>
                    </div>
                    <Link
                      href={cadastro}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-on-brand shadow-sm transition-opacity hover:opacity-90"
                    >
                      Quero esse
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Sem depoimento por enquanto: volta quando houver um real do segmento. */}

        {/* Preço */}
        <section className="border-y border-line bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-2 flex max-w-3xl items-center justify-center gap-2 text-center text-sm font-semibold text-brand-text">
              <Icon name="auto_awesome" size={16} />
              {planos.recomendacao}
            </div>
            <PricingPlansSection title={planos.title} subtitle={planos.subtitle} />
          </div>
        </section>

        {/* FAQ */}
        <section className="bg-bg py-16 sm:py-20">
          <div className="mx-auto flex max-w-4xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading eyebrow="Dúvidas frequentes" title={faq.title} subtitle={faq.subtitle} />

            <div className="flex flex-col gap-4">
              {faq.itens.map((item) => (
                <details key={item.question} className="group overflow-hidden rounded-card border border-line bg-surface">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-6 text-left">
                    <span className="text-base font-bold text-ink">{item.question}</span>
                    <svg
                      className="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </summary>
                  <p className="px-6 pb-6 text-sm text-muted">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA final */}
        <section className="border-t border-line bg-surface-2 py-16 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-text">{ctaFinal.eyebrow}</span>
            <h2 className="mt-2 text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-[32px] lg:text-[38px]">
              {ctaFinal.title}
            </h2>
            <p className="mt-3 text-base text-muted">{ctaFinal.text}</p>
            <div className="mt-6 flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Link
                href={cadastro}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-brand px-8 py-4 text-sm font-bold text-on-brand shadow-md transition-opacity hover:opacity-90"
              >
                Experimentar grátis agora
                <Icon name="arrow_forward" size={16} />
              </Link>
            </div>
            <div className="mt-4 flex items-center justify-center gap-2 text-xs text-muted">
              <Icon name="bolt" size={16} className="text-whatsapp" />
              Configuração guiada em 6 etapas, direto no painel. Sem dados de cartão.
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </ForcedLight>
  );
}
