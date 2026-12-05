'use client';

import type { ReactNode } from 'react';
import type { FeatureAccessDecision } from '@/lib/subscriptionAccess';
import { SubscriptionBlockCard } from '@/components/billing/SubscriptionBlockCard';

interface FeatureGateProps {
  access: FeatureAccessDecision;
  children: ReactNode;
  title?: string;
  onUpgrade?: (recurso: string) => void;
  onManageBilling?: () => void;
  className?: string;
}

export const FeatureGate = ({
  access,
  children,
  title,
  onUpgrade,
  onManageBilling,
  className,
}: FeatureGateProps) => {
  if (access.allowed) {
    return <>{children}</>;
  }

  // Sessão carregando: nem conteúdo nem aviso de bloqueio, até saber o status real.
  if (access.pendente) {
    return null;
  }

  return (
    <SubscriptionBlockCard
      access={access}
      title={title}
      onUpgrade={onUpgrade}
      onManageBilling={onManageBilling}
      className={className}
    />
  );
};
