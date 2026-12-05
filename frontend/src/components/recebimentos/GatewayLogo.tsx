/* eslint-disable @next/next/no-img-element -- logo estática dos kits de marca, sem otimização */
'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';

// Logo oficial do gateway numa caixa de tamanho fixo, para o nome ao lado ficar sempre
// alinhado entre os cartões. Se a imagem faltar ou falhar, a mesma caixa mostra o nome.
export function GatewayLogo({ nome, logo, className }: { nome: string; logo: string; className?: string }) {
  const [falhou, setFalhou] = useState(false);
  // Fundo branco fixo: as logos oficiais são feitas para fundo claro, mesmo no tema escuro.
  return (
    <span
      className={cn(
        'flex h-10 w-24 shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-white px-2 py-1',
        className,
      )}
    >
      {falhou ? (
        <span className="truncate text-[13px] font-bold text-neutral-800">{nome}</span>
      ) : (
        <img src={logo} alt={nome} className="max-h-full max-w-full object-contain" onError={() => setFalhou(true)} />
      )}
    </span>
  );
}
