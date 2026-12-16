import { Icon } from '@/components/ui';
import { formatDataNegocio } from '@/lib/formatters';
import type { ProgressoCortesia as Progresso } from '@/types/embaixadores';

function titulo(p: Progresso): string {
  if (!p.fim) return 'Cortesia sem prazo';
  return `${p.encerrado ? 'Período encerrado em' : 'Cortesia até'} ${formatDataNegocio(p.fim)}`;
}

/** Situação da cortesia. A renovação é decidida pela equipe: aqui só se mostra o caminho até a meta. */
export function ProgressoCortesia({ progresso: p }: { progresso: Progresso | null }) {
  if (!p) return <p className="text-sm text-muted">Sua cortesia ainda não foi ativada. Fale com o suporte.</p>;

  const faltam = p.meta ? Math.max(0, p.meta - p.pagantes) : 0;
  return (
    <div className="flex flex-col gap-3">
      <p className="font-bold text-ink">{titulo(p)}</p>
      {p.meta ? (
        <>
          <p className="text-sm text-ink">{`${p.pagantes} de ${p.meta} pagantes`}</p>
          <div
            role="progressbar"
            aria-label="Pagantes no período"
            aria-valuemin={0}
            aria-valuemax={p.meta}
            aria-valuenow={Math.min(p.pagantes, p.meta)}
            className="h-2 overflow-hidden rounded-full bg-surface-2"
          >
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (p.pagantes / p.meta) * 100)}%` }} />
          </div>
          {p.renovadaAte ? (
            <p className="flex items-center gap-1.5 text-sm font-semibold text-success-text">
              <Icon name="check_circle" size={18} />
              <span>{`Renovada até ${formatDataNegocio(p.renovadaAte)}`}</span>
            </p>
          ) : faltam === 0 ? (
            <p className="text-sm font-semibold text-success-text">
              Meta batida! A equipe do EasyAgenda+ vai analisar a renovação.
            </p>
          ) : p.encerrado ? null : (
            <p className="text-sm text-muted">{`${faltam === 1 ? 'Falta' : 'Faltam'} ${faltam} para poder renovar.`}</p>
          )}
        </>
      ) : null}
    </div>
  );
}
