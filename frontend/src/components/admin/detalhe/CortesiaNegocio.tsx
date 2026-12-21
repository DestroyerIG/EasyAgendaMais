import { Icon } from '@/components/ui';
import { rotuloPlano } from '@/lib/adminRotulos';
import { cn } from '@/lib/cn';
import { formatDataNegocio } from '@/lib/formatters';
import type { CortesiaDetalhe, CortesiaNegocioAdmin } from '@/types/admin';
import { CAIXA } from '../formato';

const SITUACAO: Record<CortesiaDetalhe['situacao'], string> = {
  ativa: 'Ativa',
  renovada: 'Renovada',
  vencida: 'Vencida',
  encerrada: 'Encerrada',
};

/** O que aconteceu com a assinatura do Asaas ao conceder. */
const cobranca = (c: CortesiaDetalhe): string => {
  if (c.cobrancaAdiada) return 'Cobrança adiada para o fim da cortesia';
  if (c.assinaturaCancelada) return 'Assinatura cancelada no Asaas';
  return 'Sem assinatura para cobrar';
};

const ate = (c: CortesiaDetalhe): string => {
  if (c.gratuidade === 'automatica') return 'grátis com indicados ativos';
  if (!c.fim) return 'sem prazo';
  return `${c.gratuidade === 'repor' ? 'repor indicados até' : 'até'} ${formatDataNegocio(c.fim)}`;
};

/** Cortesia do negócio: a atual e os períodos anteriores. Some para quem nunca teve cortesia. */
export function CortesiaNegocio({ cortesia }: { cortesia: CortesiaNegocioAdmin }) {
  const { atual } = cortesia;
  const anteriores = cortesia.historico.filter((c) => c.id !== atual?.id);
  if (!atual && anteriores.length === 0) return null;

  return (
    <section aria-labelledby="dn-cortesia" className={cn(CAIXA, 'p-5 sm:p-6')}>
      <h2 id="dn-cortesia" className="mb-4 flex items-center gap-2 text-[17px] font-bold text-ink">
        <Icon name="workspace_premium" size={20} className="text-brand-text" />
        Cortesia
      </h2>

      {atual ? (
        <div className="space-y-3">
          <p className="text-[15px] font-bold text-ink">
            {`${rotuloPlano(atual.plano)} · ${ate(atual)}`}
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">Início</dt>
            <dd className="text-ink">{formatDataNegocio(atual.inicio)}</dd>
            <dt className="text-muted">Concedida em</dt>
            <dd className="text-ink">{formatDataNegocio(atual.concedidaEm)}</dd>
            <dt className="text-muted">Motivo</dt>
            <dd className="text-ink">{atual.motivo}</dd>
            {atual.embaixador ? (
              <>
                <dt className="text-muted">Embaixador</dt>
                <dd className="text-ink">{`${atual.embaixador.nome} (${atual.embaixador.apelido})`}</dd>
              </>
            ) : null}
            <dt className="text-muted">Cobrança</dt>
            <dd className="text-ink">{cobranca(atual)}</dd>
          </dl>
        </div>
      ) : (
        <p className="text-sm text-muted">Nenhuma cortesia ativa.</p>
      )}

      {anteriores.length > 0 ? (
        <ul aria-label="Cortesias anteriores" className="mt-4 divide-y divide-line border-t border-line text-sm">
          {anteriores.map((c) => (
            <li key={c.id} className="py-2">
              <span className="font-semibold text-ink">
                {`${SITUACAO[c.situacao]} · ${rotuloPlano(c.plano)} · ${formatDataNegocio(c.inicio)} a ${c.fim ? formatDataNegocio(c.fim) : 'sem prazo'}`}
              </span>
              <span className="block text-muted">{c.motivo}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
