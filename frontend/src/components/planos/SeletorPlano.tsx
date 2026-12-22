'use client';

import type { KeyboardEvent } from 'react';
import type { PlanId } from '@/lib/plans';
import { planoDoCatalogo } from '@/lib/planCatalog';

// Solo, Equipe ou Salão na tela de pagamento. Plano bloqueado fica desligado e diz o motivo.

const PLAN_IDS: PlanId[] = ['basico', 'profissional', 'premium'];

interface SeletorPlanoProps {
  valor: PlanId;
  onChange: (plano: PlanId) => void;
  /** Motivo de cada plano que não pode ser escolhido (ex.: mais profissionais que as vagas). */
  bloqueio?: Partial<Record<PlanId, string>>;
  /** Com um pagamento em andamento, nenhum plano troca. */
  travado?: boolean;
  className?: string;
}

export function SeletorPlano({ valor, onChange, bloqueio = {}, travado = false, className = '' }: SeletorPlanoProps) {
  const livres = PLAN_IDS.filter((id) => !bloqueio[id]);

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    const passo = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
    if (!passo || travado || livres.length === 0) return;
    e.preventDefault();
    const atual = livres.indexOf(valor);
    const proximo = livres[(atual + passo + livres.length) % livres.length];
    if (proximo !== valor) onChange(proximo);
  };

  const motivos = PLAN_IDS.filter((id) => bloqueio[id]);

  return (
    <div className={className}>
      <div
        role="radiogroup"
        aria-label="Plano"
        onKeyDown={teclas}
        className="inline-flex flex-wrap rounded-full border border-line bg-surface-2 p-1"
      >
        {PLAN_IDS.map((id) => {
          const ativo = id === valor;
          const desligado = travado || Boolean(bloqueio[id]);
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={ativo}
              aria-describedby={bloqueio[id] ? `motivo-plano-${id}` : undefined}
              disabled={desligado}
              tabIndex={ativo ? 0 : -1}
              onClick={() => onChange(id)}
              className={`rounded-full px-4 py-2 text-[14px] font-semibold transition-colors disabled:cursor-not-allowed ${
                ativo ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink disabled:opacity-50 disabled:hover:text-muted'
              }`}
            >
              {planoDoCatalogo(id).nome}
            </button>
          );
        })}
      </div>
      {motivos.map((id) => (
        <p key={id} id={`motivo-plano-${id}`} className="mt-2 text-[13px] text-muted">
          {bloqueio[id]}
        </p>
      ))}
    </div>
  );
}
