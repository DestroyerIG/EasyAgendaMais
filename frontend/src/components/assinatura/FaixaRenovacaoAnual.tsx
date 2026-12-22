'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { Banner } from '@/components/ui';
import { billingApi } from '@/lib/billing';
import { dataCurta } from '@/lib/anual';

/**
 * Plano anual: a partir de 30 dias antes do fim (o servidor decide em `anual.podeRenovar`), ou com o
 * ano já acabado, leva a dona à renovação. Na tela de Plano e cobrança a própria tela já avisa.
 */
export function FaixaRenovacaoAnual() {
  const { user } = useAuth();
  const pathname = usePathname();
  const dona = user?.role === 'tenant_admin';
  const [aviso, setAviso] = useState<{ fim: string | null } | null>(null);

  useEffect(() => {
    if (!dona) return;
    let ativo = true;
    // A faixa é um extra: qualquer falha na consulta só a esconde.
    Promise.resolve()
      .then(() => billingApi.getStatus())
      .then((s) => {
        if (!ativo || s?.ciclo !== 'anual') return;
        if (!s.anual) setAviso({ fim: null });
        else if (s.anual.podeRenovar) setAviso({ fim: s.anual.fim });
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [dona]);

  // O navegador mostra /planos (o middleware reescreve para /dashboard/planos): vale qualquer um dos dois.
  const naTelaDePlanos = ['/planos', '/dashboard/planos'].some((b) => pathname === b || pathname?.startsWith(`${b}/`));
  if (!dona || !aviso || naTelaDePlanos) return null;
  const fim = dataCurta(aviso.fim);
  return (
    <Banner tone="warning">
      <span>
        <span className="font-semibold">{fim ? `Seu plano anual vai até ${fim}` : 'Seu plano anual terminou'}</span> · Ele não
        renova sozinho ·{' '}
        <Link href="/dashboard/planos" className="font-bold text-brand-text underline underline-offset-2">
          Renovar
        </Link>
      </span>
    </Banner>
  );
}
