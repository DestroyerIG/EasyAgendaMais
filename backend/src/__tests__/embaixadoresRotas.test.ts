import { vi, describe, it, beforeEach, expect } from 'vitest';
import express from 'express';

const serviceMock = vi.hoisted(() => ({
  candidatar: vi.fn(),
  apelidoDisponivel: vi.fn(),
  minha: vi.fn(),
  painel: vi.fn(),
  aviso: vi.fn(),
  fecharAviso: vi.fn(),
  listar: vi.fn(),
  decidir: vi.fn(),
}));
vi.mock('../modules/embaixadores/embaixadores.service.js', () => ({ embaixadoresService: serviceMock }));
const indicacoesMock = vi.hoisted(() => ({ conferir: vi.fn(), indicados: vi.fn() }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: indicacoesMock }));
const usuario = vi.hoisted(() => ({ atual: { userId: 'u1', businessId: 'biz-1', role: 'tenant_admin' } }));
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = usuario.atual;
    next();
  },
}));

const { authMiddleware } = await import('../middleware/auth.js');
const { requireAdmin } = await import('../middleware/rbac.js');
const publicas = (await import('../modules/embaixadores/embaixadores.routes.js')).default;
const admin = (await import('../modules/embaixadores/embaixadores.admin.routes.js')).default;
const { errorHandler } = await import('../middleware/errorHandler.js');
const supertest = (await import('supertest')).default;

const app = express();
app.use(express.json());
app.use('/api/v1/embaixadores', publicas);
app.use('/api/v1/admin/embaixadores', authMiddleware, requireAdmin, admin);
app.use(errorHandler);
const request = supertest(app);

const ID = '11111111-1111-4111-8111-111111111111';
const corpo = {
  nome: 'Ana Souza',
  whatsapp: '(11) 98888-7777',
  email: 'ana@exemplo.com',
  cidade: 'São Paulo',
  uf: 'SP',
  perfil: 'influenciador',
  segmento: 'nail',
  planoDivulgacao: 'Vou postar stories semanais mostrando a agenda.',
  jaUsa: false,
  apelido: 'ana',
  aceitouTermos: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  usuario.atual = { userId: 'u1', businessId: 'biz-1', role: 'tenant_admin' };
  serviceMock.candidatar.mockResolvedValue({ id: ID });
});

describe('rotas públicas', () => {
  it('confere o código de indicação sem login', async () => {
    indicacoesMock.conferir.mockResolvedValue({ apelido: 'ana', nome: 'Ana' });
    const r = await request.get('/api/v1/embaixadores/indicacao/ana');
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ apelido: 'ana', nome: 'Ana' });
  });
  it('candidatura válida → 201 sem negócio', async () => {
    const r = await request.post('/api/v1/embaixadores/candidaturas').send(corpo);
    expect(r.status).toBe(201);
    expect(serviceMock.candidatar).toHaveBeenCalledWith(expect.objectContaining({ whatsapp: '11988887777' }), null);
  });

  it('sem aceite dos termos → 400', async () => {
    const { aceitouTermos: _, ...sem } = corpo;
    const r = await request.post('/api/v1/embaixadores/candidaturas').send(sem);
    expect(r.status).toBe(400);
    expect(serviceMock.candidatar).not.toHaveBeenCalled();
  });

  it('checa o apelido', async () => {
    serviceMock.apelidoDisponivel.mockResolvedValue({ apelido: 'ana', disponivel: true });
    const r = await request.get('/api/v1/embaixadores/apelido/Ana');
    expect(r.status).toBe(200);
    expect(serviceMock.apelidoDisponivel).toHaveBeenCalledWith('Ana');
  });
});

describe('rotas da dona', () => {
  it('candidatura pelo painel leva o negócio', async () => {
    const r = await request.post('/api/v1/embaixadores/minha-candidatura').send(corpo);
    expect(r.status).toBe(201);
    expect(serviceMock.candidatar).toHaveBeenCalledWith(expect.anything(), 'biz-1');
  });

  it('profissional não acessa /minha', async () => {
    usuario.atual = { userId: 'u2', businessId: 'biz-1', role: 'professional' };
    const r = await request.get('/api/v1/embaixadores/minha');
    expect(r.status).toBe(403);
  });

  it('painel usa só a sessão', async () => {
    usuario.atual = { userId: 'u1', businessId: 'biz-1', role: 'tenant_admin', email: 'bia@ex.com' } as never;
    serviceMock.painel.mockResolvedValue({ status: 'aprovado' });
    const r = await request.get('/api/v1/embaixadores/painel?businessId=biz-2');
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ status: 'aprovado' });
    expect(serviceMock.painel).toHaveBeenCalledWith('biz-1', 'bia@ex.com');
  });

  it('lê e fecha o aviso do próprio negócio', async () => {
    serviceMock.aviso.mockResolvedValue({ fechado: 'convite' });
    expect((await request.get('/api/v1/embaixadores/aviso')).body.data).toEqual({ fechado: 'convite' });
    const r = await request.post('/api/v1/embaixadores/aviso/fechar').send({ situacao: 'pendente', businessId: 'biz-2' });
    expect(r.status).toBe(200);
    expect(serviceMock.fecharAviso).toHaveBeenCalledWith('biz-1', 'pendente');
  });

  it('situação desconhecida no aviso vira 400', async () => {
    expect((await request.post('/api/v1/embaixadores/aviso/fechar').send({ situacao: 'x' })).status).toBe(400);
    expect(serviceMock.fecharAviso).not.toHaveBeenCalled();
  });

  it('só a dona mexe no aviso', async () => {
    usuario.atual = { userId: 'u2', businessId: 'biz-1', role: 'employee' };
    expect((await request.get('/api/v1/embaixadores/aviso')).status).toBe(403);
    expect((await request.post('/api/v1/embaixadores/aviso/fechar').send({ situacao: 'convite' })).status).toBe(403);
  });

  it.each(['professional', 'employee'])('%s não acessa o painel', async (role) => {
    usuario.atual = { userId: 'u2', businessId: 'biz-1', role };
    expect((await request.get('/api/v1/embaixadores/painel')).status).toBe(403);
    expect(serviceMock.painel).not.toHaveBeenCalled();
  });
});

describe('rotas do admin', () => {
  beforeEach(() => {
    usuario.atual = { userId: 'admin1', businessId: null, role: 'platform_admin' } as never;
  });

  it('aba inválida → 400', async () => {
    const r = await request.get('/api/v1/admin/embaixadores?aba=xyz');
    expect(r.status).toBe(400);
  });

  it('lista por aba', async () => {
    serviceMock.listar.mockResolvedValue([]);
    const r = await request.get('/api/v1/admin/embaixadores?aba=pendentes');
    expect(r.status).toBe(200);
    expect(serviceMock.listar).toHaveBeenCalledWith('pendentes');
  });

  it('lista os indicados de um embaixador', async () => {
    indicacoesMock.indicados.mockResolvedValue([]);
    const r = await request.get(`/api/v1/admin/embaixadores/${ID}/indicados`);
    expect(r.status).toBe(200);
    expect(indicacoesMock.indicados).toHaveBeenCalledWith(ID);
  });

  it('aprovar diz se o e-mail saiu', async () => {
    serviceMock.decidir.mockResolvedValue({ emailEnviado: false });
    const r = await request.post(`/api/v1/admin/embaixadores/${ID}/aprovar`).send({});
    expect(r.body.data).toEqual({ ok: true, emailEnviado: false });
  });

  it('ação desconhecida → 400', async () => {
    const r = await request.post(`/api/v1/admin/embaixadores/${ID}/apagar`).send({});
    expect(r.status).toBe(400);
    expect(serviceMock.decidir).not.toHaveBeenCalled();
  });

  it('recusar repassa o motivo', async () => {
    const r = await request.post(`/api/v1/admin/embaixadores/${ID}/recusar`).send({ motivo: 'Fora do setor' });
    expect(r.status).toBe(200);
    expect(serviceMock.decidir).toHaveBeenCalledWith(
      ID, 'recusar', { userId: 'admin1', businessId: null }, 'Fora do setor', expect.anything(),
    );
  });

  it('dono comum não entra no admin', async () => {
    usuario.atual = { userId: 'u1', businessId: 'biz-1', role: 'tenant_admin' };
    const r = await request.get('/api/v1/admin/embaixadores?aba=pendentes');
    expect(r.status).toBe(403);
  });
});
