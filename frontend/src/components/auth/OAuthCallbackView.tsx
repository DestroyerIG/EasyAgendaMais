'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui';
import { resolvePostAuthRoute, resolveTenantPostLoginRoute, useAuth } from '@/contexts/AuthContext';
import { TelaCarregandoPainel } from './TelaCarregandoPainel';

// Mensagem para cada motivo que o BFF (/api/auth/google/callback) põe na URL.
const MENSAGENS: Record<string, string> = {
  cancelado: 'O login com o Google foi cancelado.',
  expirado: 'O login com o Google demorou demais ou foi aberto em outra janela. Tente de novo.',
  outra_conta: 'Este e-mail já está ligado a outra conta Google. Entre com a senha ou com a conta Google de antes.',
  bloqueada: 'Esta conta está bloqueada. Fale com o suporte.',
  tentativas: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
  indisponivel: 'O login com o Google não está disponível agora. Entre com e-mail e senha.',
};
const MENSAGEM_PADRAO = 'Não foi possível entrar com o Google. Tente de novo.';

/** Volta do Google. O BFF já gravou a sessão (entrou) ou a identidade para o cadastro (completar). */
export function OAuthCallbackView() {
  const router = useRouter();
  const { refreshMe } = useAuth();
  const [erro, setErro] = useState<string | null>(null);
  const iniciou = useRef(false);

  useEffect(() => {
    if (iniciou.current) return;
    iniciou.current = true;
    const q = new URLSearchParams(window.location.search);
    const resultado = q.get('google');
    if (resultado === 'completar') {
      router.replace('/cadastro/completar');
      return;
    }
    if (resultado !== 'entrou') {
      setErro(MENSAGENS[q.get('motivo') ?? ''] ?? MENSAGEM_PADRAO);
      return;
    }
    (async () => {
      const usuario = await refreshMe();
      if (!usuario) {
        setErro(MENSAGEM_PADRAO);
        return;
      }
      const destino = usuario.role === 'tenant_admin'
        ? await resolveTenantPostLoginRoute(usuario.onboarding?.bloqueante ? '/onboarding' : undefined)
        : resolvePostAuthRoute(usuario.role);
      router.replace(destino);
    })();
  }, [refreshMe, router]);

  if (!erro) {
    return <TelaCarregandoPainel mensagem="Entrando com o Google…" />;
  }

  return (
    <main className="app-theme flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-md text-center">
        <p className="text-[15px] text-ink">{erro}</p>
        <Link href="/login" className="mt-4 inline-block text-[14px] font-semibold text-brand-text hover:underline">
          Voltar para o login
        </Link>
      </Card>
    </main>
  );
}
