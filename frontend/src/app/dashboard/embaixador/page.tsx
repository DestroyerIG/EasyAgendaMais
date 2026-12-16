'use client';

import { useCallback, useEffect, useState } from 'react';
import { CardEmbaixador } from '@/components/embaixadores/CardEmbaixador';
import { PainelEmbaixador } from '@/components/embaixadores/PainelEmbaixador';
import { Button, Card, PageHeader, Skeleton } from '@/components/ui';
import { useRequireRole } from '@/hooks/useRequireRole';
import { embaixadoresApi } from '@/lib/embaixadores';
import type { PainelEmbaixador as Painel } from '@/types/embaixadores';

const PAPEIS = ['tenant_admin'];

type Estado = { tipo: 'carregando' } | { tipo: 'erro' } | { tipo: 'pronto'; painel: Painel | null };

export default function EmbaixadorPage() {
  const { isAuthorized, user } = useRequireRole({ allowedRoles: PAPEIS });
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });

  const carregar = useCallback(async () => {
    setEstado({ tipo: 'carregando' });
    try {
      setEstado({ tipo: 'pronto', painel: await embaixadoresApi.painel() });
    } catch {
      setEstado({ tipo: 'erro' });
    }
  }, []);

  useEffect(() => {
    if (isAuthorized) void carregar();
  }, [isAuthorized, carregar]);

  if (!isAuthorized) return null;

  return (
    <>
      <PageHeader tituloSoNoCelular title="Embaixador" description="Acompanhe sua participação no programa de embaixadores." />
      {estado.tipo === 'carregando' ? (
        <Skeleton className="h-64" label="Carregando seu painel" />
      ) : estado.tipo === 'erro' ? (
        <Card className="flex flex-col items-start gap-3">
          <p role="alert" className="text-sm text-ink">Não foi possível carregar o seu painel agora.</p>
          <Button variant="secondary" onClick={() => void carregar()}>Tentar de novo</Button>
        </Card>
      ) : estado.painel ? (
        <PainelEmbaixador painel={estado.painel} />
      ) : (
        <CardEmbaixador email={user?.email} />
      )}
    </>
  );
}
