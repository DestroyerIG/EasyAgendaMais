import { economiaAnual, mensalDoAnual } from '@/lib/anual';
import { formatCurrency } from '@/lib/formatters';

// Valor do anual: o equivalente por mês sempre junto do total do ano.

interface PrecoAnualProps {
  total: number;
  /** Com o preço mensal, mostra quanto o ano economiza. */
  precoMensal?: number | null;
  className?: string;
}

export function PrecoAnual({ total, precoMensal = null, className = '' }: PrecoAnualProps) {
  const economia = precoMensal ? economiaAnual(precoMensal, total) : 0;
  return (
    <div className={className}>
      <div className="text-3xl font-bold tracking-tight text-ink">
        {formatCurrency(mensalDoAnual(total))}
        <span className="ml-1 text-[14px] font-normal text-muted">/mês</span>
      </div>
      <p className="text-[14px] text-ink">{formatCurrency(total)} por ano</p>
      <p className="text-[13px] text-muted">Pix ou até 12x</p>
      {economia > 0 && (
        <p className="text-[13px] font-semibold text-success-text">Economize {formatCurrency(economia).replace(/,00$/, '')}</p>
      )}
    </div>
  );
}

/** Total do ano para este negócio: o do catálogo, ou o combinado do Salão. null = sob consulta. */
export const totalAnualDe = (
  plano: { precoAnual: number | null; sobConsulta: boolean } | null | undefined,
  valorAnualSalao: number | null | undefined,
): number | null => plano?.precoAnual ?? (plano?.sobConsulta ? valorAnualSalao ?? null : null);
