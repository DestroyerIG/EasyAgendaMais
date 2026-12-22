'use client';

import { useState } from 'react';
import { Button, Icon } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { AcaoComMotivoModal } from '@/components/admin/AcaoComMotivoModal';
import { adminApi } from '@/lib/adminApi';
import { rotuloAlertaAnual, rotuloPlano } from '@/lib/adminRotulos';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDataNegocio } from '@/lib/formatters';
import { getApiErrorMessage } from '@/utils/handleApiError';
import type { ContratoAnualAdmin } from '@/types/admin';
import { CAIXA, SEM_DADO } from '../formato';

const FINALIDADE: Record<ContratoAnualAdmin['finalidade'], string> = {
  compra: 'Compra',
  renovacao: 'Renovação',
  upgrade: 'Mudança de plano',
};

const STATUS: Record<ContratoAnualAdmin['status'], { rotulo: string; tom: string }> = {
  pago: { rotulo: 'Pago', tom: 'bg-success/12 text-success-text' },
  contestado: { rotulo: 'Contestado', tom: 'bg-danger/12 text-danger' },
  estornado: { rotulo: 'Estornado', tom: 'bg-muted/12 text-muted' },
  aguardando: { rotulo: 'Aguardando', tom: 'bg-warning/12 text-warning-text' },
  cancelado: { rotulo: 'Cancelado', tom: 'bg-muted/12 text-muted' },
};

const dataOu = (iso: string | null): string => (iso ? formatDataNegocio(iso) : SEM_DADO);

const forma = (c: ContratoAnualAdmin): string => {
  if (c.forma === 'pix') return 'no Pix';
  return c.parcelas && c.parcelas > 1 ? `em ${c.parcelas}x no cartão` : 'à vista no cartão';
};

const descricaoDoEstorno = (e: NonNullable<ContratoAnualAdmin['estorno']>): string =>
  [
    `O Asaas devolve ${formatCurrency(e.valor)} à cliente, e o valor sai do saldo da conta.`,
    e.contratos > 1 ? 'Isso inclui a mudança de plano paga neste ano.' : '',
    e.dentroDoPrazo ? '' : 'O pagamento tem mais de 7 dias: pelas regras, não há devolução.',
    // As taxas do Asaas não voltam: o saldo precisa ter o valor cheio, senão ele recusa.
    `O saldo do Asaas precisa cobrir os ${formatCurrency(e.valor)}, porque as taxas não voltam.`,
    'Depois de pedir, autorize no Asaas, em eventos críticos: sem isso o estorno não sai.',
    'Quando o Asaas confirmar, a conta volta ao plano de antes. Não dá para desfazer.',
  ].filter(Boolean).join(' ');

interface Props {
  tenantId: string;
  contratos: ContratoAnualAdmin[];
  onConcluido: () => void;
}

/** Contratos anuais pagos, com o estorno. Some para quem nunca pagou um ano. */
export function ContratosAnuais({ tenantId, contratos, onConcluido }: Props) {
  const { showToast } = useToast();
  const [aberto, setAberto] = useState<ContratoAnualAdmin | null>(null);
  const [enviando, setEnviando] = useState(false);
  if (contratos.length === 0) return null;

  const estornar = async (motivo: string) => {
    if (!aberto?.estorno) return;
    setEnviando(true);
    try {
      await adminApi.estornarAnual(tenantId, aberto.id, motivo, !aberto.estorno.dentroDoPrazo);
      showToast('Estorno pedido. Autorize no Asaas, em eventos críticos; a conta muda quando ele confirmar.', 'success');
      setAberto(null);
      onConcluido();
    } catch (e) {
      showToast(getApiErrorMessage(e, 'Não foi possível pedir o estorno.'), 'error');
      // Com dois contratos, um dos pedidos pode ter sido aceito.
      onConcluido();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section aria-labelledby="dn-anual" className={cn(CAIXA, 'p-5 sm:p-6')}>
      <h2 id="dn-anual" className="mb-4 flex items-center gap-2 text-[17px] font-bold text-ink">
        <Icon name="event_available" size={20} className="text-brand-text" />
        Plano anual
      </h2>
      <ul className="divide-y divide-line">
        {contratos.map((c) => (
          <li key={c.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-bold text-ink">{`${FINALIDADE[c.finalidade]} · ${rotuloPlano(c.plano)}`}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-bold', STATUS[c.status].tom)}>{STATUS[c.status].rotulo}</span>
              </p>
              <p className="text-ink">{`${dataOu(c.inicio)} a ${dataOu(c.fim)}`}</p>
              <p className="text-muted">{`${formatCurrency(c.valorTotal)} ${forma(c)}, em ${dataOu(c.pagoEm)}`}</p>
              {c.estorno && (
                <p className={c.estorno.dentroDoPrazo ? 'text-success-text' : 'text-muted'}>
                  {c.estorno.dentroDoPrazo ? 'Dentro dos 7 dias' : 'Fora dos 7 dias'}
                </p>
              )}
              {c.status === 'pago' && !c.estorno && <p className="text-muted">Estorne primeiro o pagamento mais novo.</p>}
              {c.alerta && (
                <p className="flex items-start gap-1.5 text-ink">
                  <Icon name="error_outline" size={18} className="shrink-0 text-warning-text" />
                  {rotuloAlertaAnual(c.alerta)}
                </p>
              )}
            </div>
            {c.estorno && (
              <Button variant="secondary" size="sm" onClick={() => setAberto(c)} className="shrink-0 self-start">
                Estornar anual
              </Button>
            )}
          </li>
        ))}
      </ul>

      {aberto?.estorno && (
        <AcaoComMotivoModal
          titulo="Estornar plano anual"
          descricao={descricaoDoEstorno(aberto.estorno)}
          rotuloConfirmar="Pedir estorno"
          perigo
          enviando={enviando}
          onConfirmar={(motivo) => void estornar(motivo)}
          onFechar={() => setAberto(null)}
        />
      )}
    </section>
  );
}
