'use client';

import { useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { evaluateFeatureAccess, type FeatureAccessDecision, type FeatureKey } from '@/lib/subscriptionAccess';

export const useSubscriptionAccess = (statusOverride?: string | null) => {
  const { user, loading } = useAuth();
  // Antes de o usuário carregar, o status vazio viraria "incomplete" e a tela piscaria
  // o aviso de teste expirado para quem está em dia.
  const pendente = loading && !user && !statusOverride;

  const plan = user?.plan || 'basico';
  const subscriptionStatus = statusOverride || user?.subscriptionStatus || 'incomplete';

  const evaluate = useCallback((feature: FeatureKey): FeatureAccessDecision => {
    const decisao = evaluateFeatureAccess({
      feature,
      plan,
      subscriptionStatus,
    });
    return pendente ? { ...decisao, pendente } : decisao;
  }, [plan, subscriptionStatus, pendente]);

  const canAccess = useCallback((feature: FeatureKey) => {
    return evaluate(feature).allowed;
  }, [evaluate]);

  return {
    plan,
    subscriptionStatus,
    evaluate,
    canAccess,
  };
};
