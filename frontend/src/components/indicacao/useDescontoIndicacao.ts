'use client';

import { useEffect, useState } from 'react';
import { billingApi, type DescontoIndicacao } from '@/lib/billing';
import type { PlanId } from '@/lib/plans';

/** Desconto de quem veio por um embaixador. Falha = sem aviso na tela: o valor cobrado é decidido no servidor. */
export function useDescontoIndicacao(ativo = true): DescontoIndicacao | null {
  const [desconto, setDesconto] = useState<DescontoIndicacao | null>(null);
  useEffect(() => {
    if (!ativo) return;
    let montado = true;
    (async () => {
      try {
        const d = await billingApi.getDescontoIndicacao();
        if (montado) setDesconto(d ?? null);
      } catch {
        /* segue sem o aviso */
      }
    })();
    return () => { montado = false; };
  }, [ativo]);
  return ativo ? desconto : null;
}

/** Valor do desconto neste plano (mesma conta do servidor: deixa no mínimo R$ 5 a pagar). */
export function valorDaIndicacao(d: DescontoIndicacao | null, plano: PlanId, preco: number | null): number {
  if (!d || preco === null || !d.planos.includes(plano)) return 0;
  const bruto = Number(((preco * d.percentual) / 100).toFixed(2));
  return Number(Math.max(0, Math.min(bruto, preco - 5)).toFixed(2));
}
