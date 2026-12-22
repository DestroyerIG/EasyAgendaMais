'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@/components/ui';
import { PixPagamento } from '@/components/planos/PixPagamento';
import { anualApi, dataCurta, esperaAnual, type CompraAnual as Compra, type FinalidadeAnual, type PreviaAnual } from '@/lib/anual';
import { formatCurrency } from '@/lib/formatters';
import type { PlanId } from '@/lib/plans';
import { getApiErrorCode, getApiErrorMessage } from '@/utils/handleApiError';
import { CpfCnpjModal } from '@/components/billing/CpfCnpjModal';
import { businessProfileApi } from '@/lib/businessProfile';
import { formatCpfCnpj, isValidCpfCnpj, normalizeCpfCnpjDigits } from '@/utils/cpfCnpj';

// Compra, renovação ou upgrade do anual: mostra o resumo antes de pagar e acompanha o pagamento.
// O Asaas pode ficar em "processando" no cartão em 12x mesmo já pago: por isso a espera consulta o
// contrato aqui e pede para não pagar de novo.

export const INTERVALO_CONSULTA_ANUAL_MS = 5000;
/** O aviso do Asaas costuma chegar em segundos: depois disto, quem cancelou no Asaas pode escolher outra forma. */
export const ESPERA_LONGA_MS = 2 * 60 * 1000;

const naoEncontrado = (e: unknown) => (e as { response?: { status?: number } } | null)?.response?.status === 404;

/** Consulta o contrato até ele ser pago ou cancelado. Contrato de outro negócio (404) conta como cancelado. */
function useAcompanharContrato(
  contratoId: string | null,
  onPago: () => void,
  onCancelado: (motivo: 'cancelado' | 'nao_encontrado') => void,
) {
  const pagoRef = useRef(onPago);
  const canceladoRef = useRef(onCancelado);
  pagoRef.current = onPago;
  canceladoRef.current = onCancelado;

  useEffect(() => {
    if (!contratoId) return;
    let ativo = true;
    const consultar = async () => {
      try {
        const s = await anualApi.situacao(contratoId);
        if (!ativo) return;
        if (s.status === 'pago') {
          ativo = false;
          window.clearInterval(timer);
          pagoRef.current();
        } else if (s.status !== 'aguardando') {
          ativo = false;
          window.clearInterval(timer);
          canceladoRef.current('cancelado');
        }
      } catch (e) {
        // 404: o contrato guardado não é deste negócio. Outra falha: tenta de novo na próxima.
        if (ativo && naoEncontrado(e)) {
          ativo = false;
          window.clearInterval(timer);
          canceladoRef.current('nao_encontrado');
        }
      }
    };
    const timer = window.setInterval(consultar, INTERVALO_CONSULTA_ANUAL_MS);
    void consultar();
    return () => {
      ativo = false;
      window.clearInterval(timer);
    };
  }, [contratoId]);
}

interface EsperaAnualProps {
  contratoId: string;
  onConfirmado: () => void;
  /** Pagamento não concluído: a tela volta a oferecer a compra. */
  onDesistiu: () => void;
}

/** Volta do cartão: espera a confirmação, sem oferecer pagar de novo. */
export function EsperaAnual({ contratoId, onConfirmado, onDesistiu }: EsperaAnualProps) {
  const [naoConcluido, setNaoConcluido] = useState(false);
  const [demorando, setDemorando] = useState(false);
  useAcompanharContrato(
    naoConcluido ? null : contratoId,
    () => { esperaAnual.limpar(); onConfirmado(); },
    (motivo) => {
      esperaAnual.limpar();
      // Contrato de outro negócio (mesma aba, outra conta): nada a esperar aqui.
      if (motivo === 'nao_encontrado') onDesistiu();
      else setNaoConcluido(true);
    },
  );
  useEffect(() => {
    const t = window.setTimeout(() => setDemorando(true), ESPERA_LONGA_MS);
    return () => window.clearTimeout(t);
  }, [contratoId]);
  const escolherOutra = () => {
    esperaAnual.limpar();
    onDesistiu();
  };

  if (naoConcluido) {
    return (
      <div role="status" className="rounded-control border border-line bg-surface-2 p-4 text-[14px] text-muted">
        <p className="font-semibold text-ink">O pagamento do plano anual não foi concluído.</p>
        <p className="mt-1">Nada foi cobrado. Você pode tentar de novo.</p>
        <Button type="button" variant="secondary" className="mt-3" onClick={onDesistiu}>Tentar de novo</Button>
      </div>
    );
  }
  return (
    <div role="status" className="rounded-control border border-warning/30 bg-warning/10 p-4 text-[14px] text-muted">
      <p className="flex items-center gap-2 font-semibold text-ink">
        <Icon name="progress_activity" size={18} className="animate-spin text-brand-text" />
        Estamos confirmando seu pagamento.
      </p>
      <p className="mt-1">
        Não pague de novo: a página do Asaas pode continuar em &quot;processando&quot; mesmo com o pagamento feito. Esta tela
        atualiza sozinha.
      </p>
      {demorando && (
        <div className="mt-3 border-t border-warning/30 pt-3">
          <p>Ainda não recebemos a confirmação. Se você cancelou ou fechou a página do Asaas sem pagar, pode escolher outra forma.</p>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={escolherOutra}>
            Escolher outra forma de pagamento
          </Button>
        </div>
      )}
    </div>
  );
}

interface CompraAnualProps {
  plano: PlanId;
  finalidade: FinalidadeAnual;
  couponCode?: string | null;
  onConfirmado: () => void;
  /** Avisa quando há um Pix aberto: a tela trava o que faria perder o QR (como trocar de ciclo). */
  onPixAberto?: (aberto: boolean) => void;
}

export function CompraAnual({ plano, finalidade, couponCode = null, onConfirmado, onPixAberto }: CompraAnualProps) {
  const [previa, setPrevia] = useState<PreviaAnual | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [pagando, setPagando] = useState<'pix' | 'card' | null>(null);
  const [pix, setPix] = useState<Extract<Compra, { paymentId: string }> | null>(null);
  const [esperaCartao, setEsperaCartao] = useState<string | null>(null);
  // Pix sem CPF/CNPJ (contas antigas): pede o documento e tenta de novo.
  const [cpfAberto, setCpfAberto] = useState(false);
  const [cpf, setCpf] = useState('');
  const [cpfErro, setCpfErro] = useState<string | null>(null);
  const [salvandoCpf, setSalvandoCpf] = useState(false);

  const pixAbertoRef = useRef(onPixAberto);
  pixAbertoRef.current = onPixAberto;
  const temPix = Boolean(pix);
  useEffect(() => {
    pixAbertoRef.current?.(temPix);
  }, [temPix]);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    setErro(null);
    setPix(null);
    anualApi
      .previa({ plan: plano, finalidade, couponCode })
      .then((p) => { if (ativo) setPrevia(p); })
      .catch((e: unknown) => {
        if (!ativo) return;
        setPrevia(null);
        setErro(getApiErrorMessage(e, 'Não foi possível calcular o plano anual agora.'));
      })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [plano, finalidade, couponCode]);

  const naoConcluido = useCallback(() => {
    setPix(null);
    setErro('O Pix venceu ou foi cancelado. Gere outro para continuar.');
  }, []);
  useAcompanharContrato(pix?.contratoId ?? null, onConfirmado, naoConcluido);

  const pagar = async (forma: 'pix' | 'card') => {
    setPagando(forma);
    setErro(null);
    try {
      const compra = await anualApi.comprar({ plan: plano, finalidade, paymentMethod: forma, couponCode });
      if ('ativado' in compra) {
        onConfirmado();
      } else if ('checkoutUrl' in compra) {
        esperaAnual.guardar(compra.contratoId);
        setEsperaCartao(compra.contratoId);
        window.location.assign(compra.checkoutUrl);
      } else {
        setPix(compra);
      }
    } catch (e: unknown) {
      const codigo = getApiErrorCode(e);
      if (forma === 'pix' && (codigo === 'CPF_CNPJ_REQUIRED' || codigo === 'INVALID_CPF_CNPJ')) {
        setCpf('');
        setCpfErro(codigo === 'INVALID_CPF_CNPJ' ? 'CPF/CNPJ inválido. Confira os números informados.' : null);
        setCpfAberto(true);
      } else {
        setErro(getApiErrorMessage(e, 'Não foi possível iniciar o pagamento agora.'));
      }
    } finally {
      setPagando(null);
    }
  };

  const salvarCpf = async () => {
    const digitos = normalizeCpfCnpjDigits(cpf);
    if (!digitos || !isValidCpfCnpj(digitos)) {
      setCpfErro('CPF/CNPJ inválido. Verifique os números informados.');
      return;
    }
    setSalvandoCpf(true);
    try {
      await businessProfileApi.updateProfile(digitos);
      setCpfAberto(false);
      setCpfErro(null);
      await pagar('pix');
    } catch (e: unknown) {
      setCpfErro(getApiErrorMessage(e, 'Não foi possível salvar o CPF/CNPJ agora.'));
    } finally {
      setSalvandoCpf(false);
    }
  };
  const modalCpf = (
    <CpfCnpjModal
      isOpen={cpfAberto}
      value={cpf}
      errorMessage={cpfErro}
      submitting={salvandoCpf}
      onChange={(v) => {
        setCpf(formatCpfCnpj(v));
        if (cpfErro) setCpfErro(null);
      }}
      onClose={() => setCpfAberto(false)}
      onSubmit={salvarCpf}
    />
  );

  if (esperaCartao) {
    return <EsperaAnual contratoId={esperaCartao} onConfirmado={onConfirmado} onDesistiu={() => setEsperaCartao(null)} />;
  }
  if (carregando) {
    return (
      <p className="flex items-center gap-2 text-[14px] text-muted">
        <Icon name="progress_activity" size={18} className="animate-spin text-brand-text" />
        Calculando o plano anual...
      </p>
    );
  }
  if (!previa) {
    return <p role="alert" className="rounded-control border border-danger/30 bg-danger/10 p-3 text-[14px] text-danger">{erro}</p>;
  }

  const upgrade = previa.finalidade === 'upgrade';
  return (
    <div className="space-y-4">
      {modalCpf}
      <dl className="space-y-2 rounded-control border border-line bg-surface-2 p-4 text-[14px]">
        {upgrade ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Diferença até o fim do seu ano</dt>
            <dd className="font-semibold text-ink">{formatCurrency(previa.valorTotal)}</dd>
          </div>
        ) : (
          <>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Plano anual</dt>
              <dd className="text-ink">{formatCurrency(previa.valorTabela)}</dd>
            </div>
            {previa.desconto > 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted">{previa.origemDesconto === 'indicacao' ? 'Desconto da indicação' : 'Desconto do cupom'}</dt>
                <dd className="font-semibold text-success-text">− {formatCurrency(previa.desconto)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-line pt-2">
              <dt className="font-semibold text-ink">Total</dt>
              <dd className="font-bold text-ink">{formatCurrency(previa.valorTotal)}</dd>
            </div>
          </>
        )}
        {!upgrade && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Começa em</dt>
            <dd className="text-ink">{dataCurta(previa.inicio)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{upgrade ? 'Seu plano continua até' : 'Vai até'}</dt>
          <dd className="text-ink">{dataCurta(previa.fim)}</dd>
        </div>
      </dl>
      <p className="text-[13px] text-muted">
        Não renova sozinho: avisamos 30 e 7 dias antes do fim. Você pode desistir em até 7 dias do pagamento, com
        reembolso total.
      </p>

      {erro && <p role="alert" className="text-[14px] text-danger">{erro}</p>}

      {pix ? (
        <PixPagamento paymentId={pix.paymentId} valor={pix.valorTotal} qrCode={pix.qrCode} pixCopyPaste={pix.pixCopyPaste} />
      ) : (
        <div className="grid gap-3">
          <Button type="button" onClick={() => pagar('pix')} disabled={Boolean(pagando)} loading={pagando === 'pix'} fullWidth>
            {pagando !== 'pix' && <Icon name="qr_code_2" size={18} />}
            Pagar com Pix
          </Button>
          <Button type="button" variant="secondary" onClick={() => pagar('card')} disabled={Boolean(pagando)} loading={pagando === 'card'} fullWidth>
            {pagando !== 'card' && <Icon name="credit_card" size={18} />}
            {previa.parcelasMax > 1 ? `Cartão em até ${previa.parcelasMax}x sem juros` : 'Pagar com cartão'}
          </Button>
        </div>
      )}
      {pix && (
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <span className="h-2 w-2 animate-pulse rounded-full bg-warning" aria-hidden="true" />
          Aguardando o Pix. A tela atualiza sozinha quando ele for confirmado.
        </p>
      )}
    </div>
  );
}
