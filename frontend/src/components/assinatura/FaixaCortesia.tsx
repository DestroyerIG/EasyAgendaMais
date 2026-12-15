import Link from 'next/link';
import { Banner } from '@/components/ui';

const DIAS_DE_AVISO = 7;

/** Últimos 7 dias da cortesia. Sem prazo (null) ou longe do fim, não aparece. */
export function FaixaCortesia({ diasRestantes }: { diasRestantes: number | null }) {
  if (diasRestantes === null || diasRestantes > DIAS_DE_AVISO) return null;
  const dias = `${diasRestantes} ${diasRestantes === 1 ? 'dia' : 'dias'}`;
  return (
    <Banner tone="warning">
      <span>
        <span className="font-semibold">Sua cortesia termina em {dias}</span> · Depois disso, a assinatura volta ao
        normal ·{' '}
        <Link href="/planos" className="font-bold text-brand-text underline underline-offset-2">
          Ver plano
        </Link>
      </span>
    </Banner>
  );
}
