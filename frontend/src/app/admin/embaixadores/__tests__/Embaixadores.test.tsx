import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { EmbaixadorAdmin } from '@/types/admin';

const adminApi = vi.hoisted(() => ({ listarEmbaixadores: vi.fn(), decidirEmbaixador: vi.fn() }));
vi.mock('@/lib/adminApi', () => ({ adminApi }));

const { default: EmbaixadoresPage } = await import('../page');

const item = (extra: Partial<EmbaixadorAdmin> = {}): EmbaixadorAdmin => ({
  id: 'e1',
  negocio: null,
  negocioId: null,
  nome: 'Ana Souza',
  whatsapp: '11988887777',
  email: 'ana@exemplo.com',
  cidade: 'Campina Grande',
  uf: 'PB',
  perfil: 'influenciador',
  segmento: 'nail',
  redeSocial: '@ana.nails',
  seguidores: 12000,
  planoDivulgacao: 'Stories semanais mostrando a agenda.',
  jaUsa: false,
  apelido: 'ana-nails',
  status: 'pendente',
  motivoRecusa: null,
  decididoEm: null,
  criadoEm: '2026-12-14T10:00:00.000Z',
  avisoWhatsapp: null,
  ...extra,
});

const abrirAba = (nome: string) => {
  const aba = screen.getByRole('tab', { name: nome });
  fireEvent.mouseDown(aba, { button: 0 });
  fireEvent.click(aba);
};

beforeEach(() => {
  vi.clearAllMocks();
  adminApi.listarEmbaixadores.mockResolvedValue([item()]);
  adminApi.decidirEmbaixador.mockResolvedValue(undefined);
});

describe('/admin/embaixadores', () => {
  it('lista a candidatura pendente com os dados para decidir', async () => {
    render(<EmbaixadoresPage />);
    expect(await screen.findByText('Ana Souza')).toBeInTheDocument();
    for (const t of ['@ana.nails', '12.000', 'Influenciador', 'Nail designer', 'Campina Grande/PB', 'Stories semanais mostrando a agenda.', 'ana-nails']) {
      expect(screen.getByText(t, { exact: false })).toBeInTheDocument();
    }
    expect(adminApi.listarEmbaixadores).toHaveBeenCalledWith('pendentes');
  });

  it('embaixador com negócio tem o link para abrir o negócio', async () => {
    adminApi.listarEmbaixadores.mockResolvedValue([item({ negocio: 'Studio Ana', negocioId: 'n1' })]);
    render(<EmbaixadoresPage />);
    expect(await screen.findByRole('link', { name: 'Abrir negócio' })).toHaveAttribute('href', '/admin/negocios/n1');
  });

  it('sem negócio ligado não há link', async () => {
    render(<EmbaixadoresPage />);
    await screen.findByText('Ana Souza');
    expect(screen.queryByRole('link', { name: 'Abrir negócio' })).toBeNull();
  });

  it('aprovar chama a API e recarrega', async () => {
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(adminApi.decidirEmbaixador).toHaveBeenCalledWith('e1', 'aprovar', undefined));
    await waitFor(() => expect(adminApi.listarEmbaixadores).toHaveBeenCalledTimes(2));
  });

  it('recusar exige motivo de pelo menos 5 caracteres', async () => {
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Recusar' }));
    const confirmar = screen.getByRole('button', { name: 'Confirmar recusa' });
    const motivo = screen.getByLabelText(/motivo da recusa/i);
    fireEvent.change(motivo, { target: { value: 'fora' } });
    expect(confirmar).toBeDisabled();
    fireEvent.change(motivo, { target: { value: 'Fora do setor de beleza' } });
    fireEvent.click(confirmar);
    await waitFor(() =>
      expect(adminApi.decidirEmbaixador).toHaveBeenCalledWith('e1', 'recusar', 'Fora do setor de beleza'),
    );
  });

  it('aprovado tem aviso no WhatsApp, pausar e encerrar', async () => {
    adminApi.listarEmbaixadores.mockResolvedValue([
      item({ status: 'aprovado', avisoWhatsapp: 'https://wa.me/5511988887777?text=oi' }),
    ]);
    render(<EmbaixadoresPage />);
    await screen.findByText('Ana Souza');
    abrirAba('Aprovados');
    const aviso = await screen.findByRole('link', { name: /avisar no whatsapp/i });
    expect(aviso).toHaveAttribute('href', 'https://wa.me/5511988887777?text=oi');
    expect(aviso).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Encerrar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reativar' })).toBeNull();
  });

  it('pausado pode ser reativado', async () => {
    adminApi.listarEmbaixadores.mockResolvedValue([item({ status: 'pausado' })]);
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(adminApi.decidirEmbaixador).toHaveBeenCalledWith('e1', 'reativar', undefined));
  });

  it('mostra o erro da API', async () => {
    adminApi.decidirEmbaixador.mockRejectedValue({ response: { data: { error: { message: 'A candidatura mudou' } } } });
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText('A candidatura mudou')).toBeInTheDocument();
  });
});
