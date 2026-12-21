import Link from 'next/link';
import { Banner } from '@/components/ui';
import { formatDataNegocio } from '@/lib/formatters';

const DIAS_DE_AVISO = 7;

interface Props {
  diasRestantes: number | null;
  cobrancaVolta?: boolean;
  /** Embaixador com menos indicados ativos que a meta: limite para repor. */
  reporAte?: string | null;
}

/** Últimos 7 dias da cortesia, ou todo o prazo para repor indicados. Sem prazo (null) ou longe do fim, não aparece. */
export function FaixaCortesia({ diasRestantes, cobrancaVolta = false, reporAte = null }: Props) {
  if (reporAte) {
    return (
      <Banner tone="warning">
        <span>
          <span className="font-semibold">Faltam indicados ativos</span> · Reponha até {formatDataNegocio(reporAte)} para continuar grátis ·{' '}
          <Link href="/embaixador" className="font-bold text-brand-text underline underline-offset-2">
            Ver indicações
          </Link>
        </span>
      </Banner>
    );
  }
  if (diasRestantes === null || diasRestantes > DIAS_DE_AVISO) return null;
  const dias = `${diasRestantes} ${diasRestantes === 1 ? 'dia' : 'dias'}`;
  return (
    <Banner tone="warning">
      <span>
        <span className="font-semibold">Sua cortesia termina em {dias}</span> ·{' '}
        {cobrancaVolta ? 'Depois disso, a cobrança no cartão volta' : 'Depois disso, escolha um plano para continuar'} ·{' '}
        <Link href="/planos" className="font-bold text-brand-text underline underline-offset-2">
          Ver plano
        </Link>
      </span>
    </Banner>
  );
}
