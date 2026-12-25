import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const papel = vi.hoisted(() => ({ role: 'tenant_admin' }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { businessName: 'Studio', role: papel.role } }) }));
vi.mock('@/hooks/useBloqueadoNaCarencia', () => ({ useBloqueadoNaCarencia: () => ({ bloqueado: false, dica: undefined }) }));
vi.mock('@/components/clientes/ListaClientes', () => ({ ListaClientes: () => <div>lista</div> }));
vi.mock('@/components/clientes/FasesClientes', () => ({ FasesClientes: () => <div>fases</div> }));
vi.mock('@/components/clientes/UltimaImportacao', () => ({ UltimaImportacao: () => <div>ultima importacao</div> }));

const { ClientModule } = await import('../ClientModule');

describe('ClientModule — importar planilha', () => {
  it('a dona vê o botão e o aviso da última importação', () => {
    papel.role = 'tenant_admin';
    render(<ClientModule />);
    expect(screen.getByRole('button', { name: /Importar planilha/ })).toBeInTheDocument();
    expect(screen.getByText('ultima importacao')).toBeInTheDocument();
  });

  it('a equipe não vê', () => {
    papel.role = 'employee';
    render(<ClientModule />);
    expect(screen.queryByRole('button', { name: /Importar planilha/ })).not.toBeInTheDocument();
    expect(screen.queryByText('ultima importacao')).not.toBeInTheDocument();
  });
});
