import { formatDataNegocio } from '@/lib/formatters';
import type { PainelEmbaixador } from '@/types/embaixadores';

type Props = Pick<PainelEmbaixador, 'ativos' | 'meta' | 'gratuidade'>;

function explicacao({ gratuidade: g, meta }: Props): string {
  const fim = g?.fim ? formatDataNegocio(g.fim) : '';
  switch (g?.situacao) {
    case 'inicial':
      return `Cortesia até ${fim}. Com ${meta} ativos, ela continua sem prazo.`;
    case 'automatica':
      return `Grátis enquanto você tiver ${meta} indicados ativos.`;
    case 'repor':
      return `Reponha até ${fim} para continuar grátis.`;
    case 'sem_prazo':
      return 'Cortesia sem prazo.';
    case 'pausada':
      return `Cortesia até ${fim}. Com a participação pausada, ela não se renova.`;
    case 'terminou':
      return `Sua gratuidade terminou. Com ${meta} indicados ativos, ela volta.`;
    case 'encerrada':
      return 'Sua cortesia foi encerrada. Fale com o suporte.';
    default:
      return 'Sua cortesia ainda não foi ativada. Fale com o suporte.';
  }
}

/** Situação da cortesia e quantos indicados estão com a assinatura em dia. */
export function ProgressoCortesia(props: Props) {
  const { ativos, meta, gratuidade } = props;
  const comMeta = gratuidade && gratuidade.situacao !== 'sem_prazo' && gratuidade.situacao !== 'encerrada';
  return (
    <div className="flex flex-col gap-3">
      {comMeta ? (
        <>
          <p className="font-bold text-ink">{ativos > meta ? `${ativos} ativos` : `${ativos} de ${meta} ativos`}</p>
          <div
            role="progressbar"
            aria-label="Indicados ativos"
            aria-valuemin={0}
            aria-valuemax={meta}
            aria-valuenow={Math.min(ativos, meta)}
            className="h-2 overflow-hidden rounded-full bg-surface-2"
          >
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (ativos / meta) * 100)}%` }} />
          </div>
        </>
      ) : null}
      <p className={gratuidade?.situacao === 'automatica' ? 'text-sm font-semibold text-success-text' : 'text-sm text-muted'}>
        {explicacao(props)}
      </p>
    </div>
  );
}
