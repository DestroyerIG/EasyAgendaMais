'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { embaixadoresApi } from '@/lib/embaixadores';

/** Dona com participação ativa ou pausada no programa de embaixadores. Na dúvida (carregando, erro), false. */
export function useEhEmbaixador(): boolean {
  const { user } = useAuth();
  const dona = user?.role === 'tenant_admin';
  const [eh, setEh] = useState(false);

  useEffect(() => {
    if (!dona) return;
    let cancelado = false;
    embaixadoresApi
      .minha()
      .then((c) => { if (!cancelado) setEh(c?.status === 'aprovado' || c?.status === 'pausado'); })
      .catch(() => { /* o item some do menu; o resto do painel segue igual */ });
    return () => { cancelado = true; };
  }, [dona]);

  return dona && eh;
}
