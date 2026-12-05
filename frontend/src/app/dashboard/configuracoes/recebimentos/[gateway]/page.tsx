'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { GatewayPassos } from '@/components/recebimentos/GatewayPassos';
import { InfinitePayPassos } from '@/components/recebimentos/InfinitePayPassos';
import { Banner, Icon, PageHeader } from '@/components/ui';

export default function RecebimentoGatewayPage() {
  const { user } = useAuth();
  const params = useParams<{ gateway: string }>();

  return (
    <>
      {/* Mesmo link de volta das outras subpáginas de Configurações, apontando para Recebimentos. */}
      <nav aria-label="Voltar para Recebimentos" className="mb-4">
        <Link
          href="/configuracoes/recebimentos"
          className="inline-flex items-center gap-1 text-[15px] font-semibold text-muted transition-colors hover:text-ink"
        >
          <Icon name="arrow_back" size={18} /> Recebimentos
        </Link>
      </nav>
      <PageHeader title="Recebimentos" />
      {user?.role !== 'tenant_admin' ? (
        <Banner tone="warning" variant="inline">Só quem administra o negócio pode mexer nos recebimentos.</Banner>
      ) : params.gateway === 'infinitepay' ? (
        <InfinitePayPassos />
      ) : (
        <GatewayPassos gatewayId={params.gateway} />
      )}
    </>
  );
}
