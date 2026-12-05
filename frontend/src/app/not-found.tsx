import Link from 'next/link';
import { Icon } from '@/components/ui';
import { CascaPublica } from '@/components/publicBooking/CascaPublica';

export const metadata = { title: 'Página não encontrada', robots: { index: false } };

// Substitui o 404 padrão do Next (fundo preto, em inglês) por um no visual do produto.
export default function NotFound() {
  return (
    <CascaPublica cor={null}>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-2 text-muted">
          <Icon name="search_off" size={36} />
        </span>
        <h1 className="text-[24px] font-bold text-ink">Página não encontrada</h1>
        <p className="max-w-sm text-[15px] text-muted">
          O endereço pode ter mudado ou estar digitado errado.
        </p>
        <Link
          href="/"
          className="mt-2 inline-flex min-h-11 items-center justify-center rounded-control bg-brand px-5 text-[14px] font-bold text-on-brand transition-opacity hover:opacity-90"
        >
          Voltar ao início
        </Link>
      </main>
    </CascaPublica>
  );
}
