'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { getPlanShellLabel } from '@/lib/plans';
import { getActiveNavItem, getNavItem } from '@/lib/navigation';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { BottomNav } from './BottomNav';
import { MoreSheet } from './MoreSheet';
import { TrialBanner } from './TrialBanner';
import { TopBarSearchProvider } from './TopBarSearchContext';
import { useVocabulario } from '@/hooks/useVocabulario';
import { useEhEmbaixador } from '@/hooks/useEhEmbaixador';
import { useEstadoConta } from '@/hooks/useEstadoConta';
import { AvaliarSistemaModal } from '@/components/depoimentos/AvaliarSistemaModal';
import { FaixaContingencia } from '@/components/assinatura/FaixaContingencia';
import { FaixaCortesia } from '@/components/assinatura/FaixaCortesia';
import { FaixaRenovacaoAnual } from '@/components/assinatura/FaixaRenovacaoAnual';
import { CompletarDados } from '@/components/conta/CompletarDados';
import { TourProvider } from '@/components/tour/TourProvider';

const MARCA_CONTINGENCIA = 'easyagenda:contingenciaVista';
const PAGINAS_LIVRES_BLOQUEIO = ['/dashboard/assinatura', '/dashboard/planos'];
const naPagina = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

// Cargo exibido na pílula de usuário da barra superior — só os papéis que chegam
// à casca do painel (tenant_admin e employee; platform_admin vai para /admin).
// O employee aparece com o termo do segmento ("Barbeiro", "Nail designer").
const ROLE_LABEL: Record<string, string> = {
  tenant_admin: 'Administradora',
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { prof } = useVocabulario();
  const [moreOpen, setMoreOpen] = useState(false);
  const [avaliarOpen, setAvaliarOpen] = useState(false);
  // O papel `professional` usa só o app da bancada (fase 5): o painel fica fechado para ele.
  const ehProfissional = user?.role === 'professional';
  // Conta nova da dona: as etapas 1 a 3 do onboarding vêm antes do painel (fase 6).
  const onboardingPendente = user?.role === 'tenant_admin' && user.onboarding?.bloqueante === true;

  const { estado } = useEstadoConta();
  const tipoEstado = estado?.tipo;
  const embaixador = useEhEmbaixador();

  useEffect(() => {
    if (!tipoEstado || tipoEstado === 'ativa' || ehProfissional || onboardingPendente) return;
    if (naPagina(pathname, '/dashboard/assinatura')) return;
    if (tipoEstado === 'bloqueada') {
      if (!PAGINAS_LIVRES_BLOQUEIO.some((p) => naPagina(pathname, p))) router.replace('/dashboard/assinatura');
      return;
    }
    // Carência: leva à tela da assinatura só na primeira tela da sessão.
    let vista = false;
    try {
      vista = window.sessionStorage.getItem(MARCA_CONTINGENCIA) === '1';
    } catch {
      /* sem sessionStorage: trata como não vista */
    }
    if (vista) return;
    try {
      window.sessionStorage.setItem(MARCA_CONTINGENCIA, '1');
    } catch {
      /* ignora */
    }
    router.replace('/dashboard/assinatura');
  }, [tipoEstado, pathname, ehProfissional, onboardingPendente, router]);

  useEffect(() => {
    if (ehProfissional) router.replace('/bancada');
    else if (onboardingPendente) router.replace('/onboarding');
  }, [ehProfissional, onboardingPendente, router]);

  const activeId = getActiveNavItem(pathname);
  // Sem a conta carregada, nome/plano/papel ficam vazios e o menu mostra um carregando
  // neutro, em vez de "Seu negócio · Plano Solo" piscando antes dos dados reais.
  const businessName = user ? user.businessName || 'Seu negócio' : '';
  const planLabel = user ? getPlanShellLabel(user.plan || '') : '';
  const roleLabel = !user ? '' : user.role === 'employee' ? prof.S : (user.role && ROLE_LABEL[user.role]) || 'Administradora';
  const title = activeId ? getNavItem(activeId).label : 'EasyAgenda+';
  const handleLogout = () => {
    void logout();
  };

  // Só a dona do negócio avalia o sistema; o item fica fora do menu para os demais papéis.
  const onAvaliar = user?.role === 'tenant_admin' ? () => setAvaliarOpen(true) : undefined;

  if (ehProfissional || onboardingPendente) return <div className="app-theme min-h-screen" />;

  return (
    <TourProvider>
    <div className="app-theme min-h-screen">
      <TopBarSearchProvider>
        <Sidebar activeId={activeId} businessName={businessName} planLabel={planLabel} logoUrl={user?.logoUrl} embaixador={embaixador} />
        <div className="lg:pl-[248px]">
          <TopBar activeId={activeId} pageTitle={title} businessName={businessName} logoUrl={user?.logoUrl} roleLabel={roleLabel} onLogout={handleLogout} onAvaliar={onAvaliar} />
          <TrialBanner />
          {estado?.tipo === 'carencia' && <FaixaContingencia diasRestantes={estado.diasRestantes} />}
          {estado?.tipo === 'ativa' && estado.cortesia && user?.role === 'tenant_admin' && (
            <FaixaCortesia
              diasRestantes={estado.cortesia.diasRestantes}
              cobrancaVolta={estado.cortesia.cobrancaVolta}
              reporAte={estado.cortesia.gratuidade === 'repor' ? estado.cortesia.fim : null}
            />
          )}
          {estado?.tipo === 'ativa' && !estado.cortesia && user?.role === 'tenant_admin' && <FaixaRenovacaoAnual />}
          <main id="main-content" className="mx-auto max-w-7xl px-4 pb-28 pt-4 lg:px-8 lg:pb-10 lg:pt-8">
            {children}
          </main>
        </div>
      </TopBarSearchProvider>
      <CompletarDados />
      {avaliarOpen && <AvaliarSistemaModal isOpen origem="menu" onClose={() => setAvaliarOpen(false)} />}
      <BottomNav activeId={activeId} onOpenMore={() => setMoreOpen(true)} />
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} activeId={activeId} onLogout={handleLogout} embaixador={embaixador} />
    </div>
    </TourProvider>
  );
}
