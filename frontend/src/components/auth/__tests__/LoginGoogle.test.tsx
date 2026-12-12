import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const mockPost = vi.fn();
const mockGet = vi.fn();
const mockReplace = vi.fn();
const mockRefreshMe = vi.fn();
const mockRotaDona = vi.fn();
const mockAssign = vi.fn();

vi.mock('@/lib/api', () => ({ default: { post: mockPost, get: mockGet } }));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: null, loading: false, isAuthenticated: false,
    login: vi.fn(), register: vi.fn(), logout: vi.fn(), refreshMe: mockRefreshMe,
  }),
  resolveTenantPostLoginRoute: mockRotaDona,
  resolvePostAuthRoute: (role: string) => (role === 'professional' ? '/bancada' : '/admin'),
}));

vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
}));

const { AuthForm } = await import('../AuthForm');
const { OAuthCallbackView } = await import('../OAuthCallbackView');
const { CompletarCadastroView } = await import('../CompletarCadastroView');

const irPara = (url: string) => window.history.replaceState({}, '', url);
const localOriginal = window.location;

describe('Login com Google', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO = '1';
    mockRefreshMe.mockResolvedValue({ id: 'u1', role: 'tenant_admin' });
    mockRotaDona.mockResolvedValue('/dashboard');
  });
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO;
    Object.defineProperty(window, 'location', { configurable: true, value: localOriginal });
    irPara('/');
  });

  it('mostra Continuar com Google quando ativo', () => {
    irPara('/login');
    const { unmount } = render(<AuthForm mode="login" />);
    expect(screen.getByRole('button', { name: 'Continuar com Google' })).toBeInTheDocument();
    unmount();
    irPara('/cadastro');
    render(<AuthForm mode="register" />);
    expect(screen.getByRole('button', { name: 'Continuar com Google' })).toBeInTheDocument();
  });

  it('sem a variável o botão não aparece', () => {
    delete process.env.NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO;
    render(<AuthForm mode="login" />);
    expect(screen.queryByRole('button', { name: 'Continuar com Google' })).not.toBeInTheDocument();
  });

  it('o botão vai ao BFF do site levando o plano', () => {
    irPara('/cadastro?plan=premium');
    render(<AuthForm mode="register" />);
    Object.defineProperty(window, 'location', { configurable: true, value: { ...localOriginal, assign: mockAssign } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar com Google' }));
    expect(mockAssign).toHaveBeenCalledWith('/api/auth/google?plano=premium');
  });

  it('volta com a sessão aberta: carrega a conta e segue para o destino', async () => {
    irPara('/auth/callback?google=entrou');
    render(<OAuthCallbackView />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
    expect(mockRefreshMe).toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('volta sem conta: vai completar o cadastro', async () => {
    irPara('/auth/callback?google=completar');
    render(<OAuthCallbackView />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/cadastro/completar'));
    expect(mockRefreshMe).not.toHaveBeenCalled();
  });

  it('volta com erro: mostra o motivo', async () => {
    irPara('/auth/callback?google=erro&motivo=outra_conta');
    render(<OAuthCallbackView />);
    expect(await screen.findByText(/já está ligado a outra conta Google/)).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('completar lê a identidade pelo BFF e envia só os dados do negócio', async () => {
    mockGet.mockResolvedValue({ data: { email: 'dona@x.com', nome: 'Ana Souza', plano: 'premium' } });
    mockPost.mockResolvedValue({ data: { paymentRequired: true, desiredPlan: 'premium' } });
    render(<CompletarCadastroView />);

    expect(await screen.findByText('dona@x.com')).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith('/auth/google/cadastro');
    expect(screen.getByLabelText('Nome do responsável')).toHaveValue('Ana Souza');
    expect(screen.queryByLabelText(/senha/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Nome do negócio'), { target: { value: 'Studio Aurora' } });
    fireEvent.change(screen.getByLabelText('WhatsApp'), { target: { value: '11999999999' } });
    fireEvent.change(screen.getByLabelText('CPF/CNPJ'), { target: { value: '529.982.247-25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/auth/google/completar', {
      businessName: 'Studio Aurora', ownerName: 'Ana Souza', whatsapp: '11999999999', cpfCnpj: '52998224725', desiredPlan: 'premium',
    }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/pagamento?from=confirm&plan=premium'));
    expect(mockRefreshMe).toHaveBeenCalled();
  });

  it('completar sem identidade (venceu ou não existe) volta ao cadastro', async () => {
    mockGet.mockRejectedValue(new Error('401'));
    render(<CompletarCadastroView />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/cadastro'));
  });
});
