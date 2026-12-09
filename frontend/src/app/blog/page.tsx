import type { Metadata } from 'next';
import { PublicNavbar } from '@/components/marketing/PublicNavbar';
import { PublicFooter } from '@/components/marketing/PublicFooter';
import { ForcedLight } from '@/components/theme/ForcedLight';
import { ARTIGOS } from '@/components/marketing/blog/artigos';
import { CartaoDeArtigo } from '@/components/marketing/blog/CartaoDeArtigo';

const TITULO = 'Blog do EasyAgenda+: dicas para salão, barbearia e estética';
const DESCRICAO =
  'Dicas práticas para quem trabalha com horário marcado: como diminuir faltas, cobrar sinal no Pix, mandar lembretes no WhatsApp e organizar a agenda.';

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/blog' },
  openGraph: { title: TITULO, description: DESCRICAO, type: 'website', url: '/blog' },
  twitter: { card: 'summary_large_image', title: TITULO, description: DESCRICAO },
};

export default function BlogPage() {
  return (
    <ForcedLight className="min-h-screen bg-bg text-ink">
      <PublicNavbar />

      <main id="main-content">
        <section className="border-b border-line bg-surface py-12 sm:py-16">
          <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 sm:px-6">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-text">Blog</span>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl">
              Dicas para quem trabalha com horário marcado
            </h1>
            <p className="max-w-2xl text-base text-muted sm:text-lg">
              Agenda, faltas, WhatsApp e pagamentos para salões, barbearias, clínicas de estética, lash designers e
              manicures.
            </p>
          </div>
        </section>

        <section className="py-12 sm:py-16">
          <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 px-4 sm:px-6 md:grid-cols-2 lg:grid-cols-3">
            {ARTIGOS.map((artigo) => (
              <CartaoDeArtigo key={artigo.slug} artigo={artigo} />
            ))}
          </div>
        </section>
      </main>

      <PublicFooter />
    </ForcedLight>
  );
}
