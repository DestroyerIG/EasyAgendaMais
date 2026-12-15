'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button, buttonVariants } from '@/components/ui';
import { adminApi } from '@/lib/adminApi';
import { formatDataNegocio, formatDataPura } from '@/lib/formatters';
import type { EmbaixadorAdmin, IndicadoAdmin } from '@/types/admin';

const MOTIVO: Record<NonNullable<IndicadoAdmin['motivo']>, string> = {
  email: 'mesmo e-mail do embaixador',
  whatsapp: 'mesmo WhatsApp do embaixador',
  cpf_cnpj: 'mesmo CPF/CNPJ do embaixador',
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function situacaoDe(i: IndicadoAdmin): string {
  if (i.situacao === 'autoindicacao') return `Não conta: ${i.motivo ? MOTIVO[i.motivo] : 'indicação do próprio negócio'}`;
  return i.primeiroPagamentoEm ? `Pagou em ${formatDataPura(i.primeiroPagamentoEm)}` : 'Ainda não pagou';
}

function Progresso({ e }: { e: EmbaixadorAdmin }) {
  const p = e.progresso;
  // Sem cortesia ou sem prazo não há meta: ficam só os totais.
  if (!p?.meta || !p.fim) return null;
  const bateu = p.pagantes >= p.meta;
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-ink">
        {p.pagantes} de {p.meta} pagantes {p.encerrado ? 'no período encerrado em' : 'até'} {formatDataNegocio(p.fim)}
      </p>
      {p.renovadaAte ? (
        <p className="text-sm font-semibold text-success-text">Renovada até {formatDataNegocio(p.renovadaAte)}</p>
      ) : bateu && e.negocioId ? (
        <Link href={`/admin/negocios/${e.negocioId}`} className={buttonVariants({ size: 'sm' })}>
          Pode renovar
        </Link>
      ) : null}
    </div>
  );
}

/** Link, resultados e lista de quem veio por este embaixador. */
export function IndicacoesEmbaixador({ embaixador: e }: { embaixador: EmbaixadorAdmin }) {
  const [copia, setCopia] = useState<'ok' | 'erro' | null>(null);
  const [aberto, setAberto] = useState(false);
  const [indicados, setIndicados] = useState<IndicadoAdmin[] | null>(null);
  const [erro, setErro] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(e.link);
      setCopia('ok');
    } catch {
      setCopia('erro');
    }
  };

  const alternar = async () => {
    if (aberto) {
      setAberto(false);
      return;
    }
    setAberto(true);
    setErro(false);
    try {
      setIndicados(await adminApi.indicadosDoEmbaixador(e.id));
    } catch {
      setErro(true);
    }
  };

  return (
    <section aria-label={`Indicações de ${e.nome}`} className="space-y-3 rounded-control border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-all text-sm text-ink">{e.link}</p>
        <Button size="sm" variant="secondary" onClick={() => void copiar()}>
          {copia === 'ok' ? 'Copiado' : 'Copiar link'}
        </Button>
      </div>
      {copia === 'erro' ? <p role="alert" className="text-xs text-danger">Não foi possível copiar. Selecione o link acima.</p> : null}

      <p className="text-sm text-muted">
        {`${plural(e.cadastros, 'cadastro', 'cadastros')} · ${plural(e.pagantes, 'pagante', 'pagantes')}`}
      </p>
      <Progresso e={e} />

      <Button size="sm" variant="ghost" aria-expanded={aberto} onClick={() => void alternar()}>
        {aberto ? 'Esconder indicados' : 'Ver indicados'}
      </Button>
      {aberto ? (
        erro ? (
          <p role="alert" className="text-sm text-danger">Não foi possível carregar os indicados. Tente de novo.</p>
        ) : indicados === null ? (
          <p className="text-sm text-muted">Carregando...</p>
        ) : indicados.length === 0 ? (
          <p className="text-sm text-muted">Ninguém se cadastrou por este embaixador ainda.</p>
        ) : (
          <ul className="divide-y divide-line">
            {indicados.map((i) => (
              <li key={i.negocioId} className="py-2 text-sm">
                <Link href={`/admin/negocios/${i.negocioId}`} className="font-semibold text-brand-text hover:underline">
                  {i.negocio}
                </Link>
                <p className="text-muted">
                  {`${formatDataNegocio(i.criadoEm)} · ${i.origem === 'link' ? 'Pelo link' : 'Pelo código'} · ${situacaoDe(i)}`}
                </p>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
