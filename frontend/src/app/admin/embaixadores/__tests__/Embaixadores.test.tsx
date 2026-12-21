import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { EmbaixadorAdmin } from '@/types/admin';

const adminApi = vi.hoisted(() => ({ listarEmbaixadores: vi.fn(), decidirEmbaixador: vi.fn(), indicadosDoEmbaixador: vi.fn() }));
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
  link: 'https://site.test/?ref=ana-nails',
  cadastros: 0,
  pagantes: 0,
  ativos: 0,
  meta: 3,
  gratuidade: null,
  precisaConceder: false,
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
  adminApi.decidirEmbaixador.mockResolvedValue({ emailEnviado: null });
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

  const aprovado = (extra: Partial<EmbaixadorAdmin> = {}) =>
    item({ status: 'aprovado', negocioId: 'n1', cadastros: 5, pagantes: 2, ativos: 2, gratuidade: { situacao: 'inicial', fim: '2027-06-14T12:00:00.000Z' }, ...extra });

  it('aprovado mostra o link, os cadastros e os ativos', async () => {
    adminApi.listarEmbaixadores.mockResolvedValue([aprovado()]);
    render(<EmbaixadoresPage />);
    expect(await screen.findByText('https://site.test/?ref=ana-nails')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar link' })).toBeInTheDocument();
    expect(screen.getByText('5 cadastros · 2 pagantes')).toBeInTheDocument();
    expect(screen.getByText('2 de 3 ativos · Cortesia até 14/06/2027')).toBeInTheDocument();
    expect(screen.queryByText(/Pode renovar|conceder cortesia/)).toBeNull();
  });

  it('mostra cada situação da gratuidade e chama o admin só quando depende dele', async () => {
    adminApi.listarEmbaixadores.mockResolvedValue([
      aprovado({ ativos: 4, gratuidade: { situacao: 'automatica', fim: null } }),
      aprovado({ id: 'e2', gratuidade: { situacao: 'repor', fim: '2027-08-10T02:59:59.999Z' } }),
      aprovado({ id: 'e3', ativos: 3, gratuidade: null, precisaConceder: true }),
    ]);
    render(<EmbaixadoresPage />);
    expect(await screen.findByText('4 ativos · Grátis automático')).toBeInTheDocument();
    expect(screen.getByText('2 de 3 ativos · Repor até 09/08/2027')).toBeInTheDocument();
    expect(screen.getByText('3 de 3 ativos')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '3 ativos: conceder cortesia' })).toHaveAttribute('href', '/admin/negocios/n1');
  });

  it('pendente não mostra link nem números', async () => {
    render(<EmbaixadoresPage />);
    await screen.findByText('Ana Souza');
    expect(screen.queryByRole('button', { name: 'Copiar link' })).toBeNull();
    expect(screen.queryByText(/cadastros/)).toBeNull();
  });

  it('"Ver indicados" lista quem veio, com a situação', async () => {
    adminApi.listarEmbaixadores.mockResolvedValue([aprovado()]);
    const base = { criadoEm: '2026-12-16T12:00:00.000Z', origem: 'link', situacao: 'valida', motivo: null, primeiroPagamentoEm: null, ativo: false };
    adminApi.indicadosDoEmbaixador.mockResolvedValue([
      { ...base, negocioId: 'b1', negocio: 'Barbearia Zé', primeiroPagamentoEm: '2026-12-20', ativo: true },
      { ...base, negocioId: 'b4', negocio: 'Esmalteria Sol', primeiroPagamentoEm: '2026-12-21' },
      { ...base, negocioId: 'b2', negocio: 'Studio Lu', origem: 'codigo' },
      { ...base, negocioId: 'b3', negocio: 'Ana 2', situacao: 'autoindicacao', motivo: 'whatsapp' },
    ]);
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver indicados' }));
    expect(await screen.findByRole('link', { name: 'Barbearia Zé' })).toHaveAttribute('href', '/admin/negocios/b1');
    expect(screen.getByText(/Ativo · Pagou em 20\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/Inativo · Pagou em 21\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/Ainda não pagou/)).toBeInTheDocument();
    expect(screen.getByText(/Não conta: mesmo WhatsApp do embaixador/)).toBeInTheDocument();
  });

  it('avisa quando o e-mail da aprovação não saiu', async () => {
    adminApi.decidirEmbaixador.mockResolvedValue({ emailEnviado: false });
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText(/o e-mail não saiu/)).toBeInTheDocument();
  });

  it('avisa quando o e-mail da recusa não saiu', async () => {
    adminApi.decidirEmbaixador.mockResolvedValue({ emailEnviado: false });
    render(<EmbaixadoresPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Recusar' }));
    fireEvent.change(screen.getByLabelText('Motivo da recusa'), { target: { value: 'Perfil fora do setor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar recusa' }));
    expect(await screen.findByText(/Candidatura recusada, mas o e-mail não saiu/)).toBeInTheDocument();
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
