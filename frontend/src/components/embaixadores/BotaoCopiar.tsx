'use client';

import { useState } from 'react';
import { Button, Icon } from '@/components/ui';

export interface BotaoCopiarProps {
  texto: string;
  rotulo: string;
  /** Nome para leitor de tela quando há vários botões iguais na página. */
  nome?: string;
}

/** Copia o texto. Se o navegador não deixar, pede para selecionar o que já está na tela. */
export function BotaoCopiar({ texto, rotulo, nome }: BotaoCopiarProps) {
  const [copia, setCopia] = useState<'ok' | 'erro' | null>(null);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopia('ok');
    } catch {
      setCopia('erro');
    }
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Button size="sm" variant="secondary" aria-label={copia === 'ok' ? undefined : nome} onClick={() => void copiar()}>
        <Icon name="content_copy" size={18} />
        {copia === 'ok' ? 'Copiado' : rotulo}
      </Button>
      {copia === 'erro' ? (
        <p role="alert" className="text-xs text-danger">Não foi possível copiar. Selecione o texto e copie.</p>
      ) : null}
    </div>
  );
}
