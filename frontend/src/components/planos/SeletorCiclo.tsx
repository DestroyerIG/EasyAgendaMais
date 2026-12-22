'use client';

import type { KeyboardEvent } from 'react';
import type { Ciclo } from '@/lib/anual';

// Mensal ou Anual, nas telas de compra. Só aparece com a chave do anual ligada (quem usa decide).

const OPCOES: { valor: Ciclo; rotulo: string }[] = [
  { valor: 'mensal', rotulo: 'Mensal' },
  { valor: 'anual', rotulo: 'Anual · economize 20%' },
];

interface SeletorCicloProps {
  valor: Ciclo;
  onChange: (ciclo: Ciclo) => void;
  className?: string;
}

export function SeletorCiclo({ valor, onChange, className = '' }: SeletorCicloProps) {
  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    onChange(valor === 'mensal' ? 'anual' : 'mensal');
  };

  return (
    <div
      role="radiogroup"
      aria-label="Forma de cobrança"
      onKeyDown={teclas}
      className={`inline-flex rounded-full border border-line bg-surface-2 p-1 ${className}`}
    >
      {OPCOES.map((o) => {
        const ativo = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            tabIndex={ativo ? 0 : -1}
            onClick={() => onChange(o.valor)}
            className={`rounded-full px-4 py-2 text-[14px] font-semibold transition-colors ${
              ativo ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'
            }`}
          >
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}
