import { vi, describe, it, beforeEach, expect } from 'vitest';
import express from 'express';

const service = vi.hoisted(() => ({
  previa: vi.fn(), criar: vi.fn(), gravarLote: vi.fn(), ultima: vi.fn(), desfazer: vi.fn(),
}));

vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { userId: 'u1', businessId: 'b1', role: req.header('x-role') ?? 'tenant_admin' };
    next();
  },
}));
vi.mock('../middleware/subscriptionGuard.js', () => ({
  requireFeature: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
vi.mock('../modules/importacaoClientes/importacao.service.js', () => ({ importacaoService: service }));

const router = (await import('../modules/importacaoClientes/importacao.routes.js')).default;
const { errorHandler } = await import('../middleware/errorHandler.js');
const supertest = (await import('supertest')).default;

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1/importacoes-clientes', router);
app.use(errorHandler);
const request = supertest(app);

const ID = '11111111-1111-4111-8111-111111111111';
const linhas = (n: number) => Array.from({ length: n }, (_, i) => ({ linha: i + 2, nome: 'Ana', telefone: '11987654321' }));

beforeEach(() => vi.clearAllMocks());

describe('rotas da importação de clientes', () => {
  it('employee não faz prévia (403)', async () => {
    const r = await request.post('/api/v1/importacoes-clientes/previa').set('x-role', 'employee').send({ linhas: linhas(1) });
    expect(r.status).toBe(403);
    expect(service.previa).not.toHaveBeenCalled();
  });

  it('dona faz a prévia', async () => {
    service.previa.mockResolvedValue([]);
    const r = await request.post('/api/v1/importacoes-clientes/previa').send({ linhas: linhas(2) });
    expect(r.status).toBe(200);
    expect(service.previa).toHaveBeenCalledWith('b1', linhas(2));
  });

  it('lote com 501 linhas → 400', async () => {
    const r = await request.post(`/api/v1/importacoes-clientes/${ID}/lote`).send({ linhas: linhas(501) });
    expect(r.status).toBe(400);
    expect(service.gravarLote).not.toHaveBeenCalled();
  });

  it('importação com 5001 linhas → 400', async () => {
    const r = await request.post('/api/v1/importacoes-clientes').send({ arquivo: 'a.xlsx', totalLinhas: 5001 });
    expect(r.status).toBe(400);
  });

  it('cria a importação com quem importou', async () => {
    service.criar.mockResolvedValue({ id: ID });
    const r = await request.post('/api/v1/importacoes-clientes').send({ arquivo: 'a.xlsx', totalLinhas: 10 });
    expect(r.status).toBe(201);
    expect(service.criar).toHaveBeenCalledWith('b1', 'u1', { arquivo: 'a.xlsx', totalLinhas: 10 });
  });

  it('grava um lote com aceitarSemCampo falso por padrão', async () => {
    service.gravarLote.mockResolvedValue({ cadastradas: 1 });
    const r = await request.post(`/api/v1/importacoes-clientes/${ID}/lote`).send({ linhas: linhas(1) });
    expect(r.status).toBe(200);
    expect(service.gravarLote).toHaveBeenCalledWith('b1', ID, { linhas: linhas(1), aceitarSemCampo: false });
  });

  it('id que não é UUID → 404', async () => {
    const r = await request.post('/api/v1/importacoes-clientes/abc/lote').send({ linhas: linhas(1) });
    expect(r.status).toBe(404);
  });

  it('employee não desfaz (403)', async () => {
    const r = await request.post(`/api/v1/importacoes-clientes/${ID}/desfazer`).set('x-role', 'employee');
    expect(r.status).toBe(403);
    expect(service.desfazer).not.toHaveBeenCalled();
  });

  it('dona desfaz e vê a última', async () => {
    service.desfazer.mockResolvedValue({ removidas: 1, ficaram: 0 });
    expect((await request.post(`/api/v1/importacoes-clientes/${ID}/desfazer`)).status).toBe(200);
    expect(service.desfazer).toHaveBeenCalledWith('b1', ID);
    service.ultima.mockResolvedValue(null);
    expect((await request.get('/api/v1/importacoes-clientes/ultima')).status).toBe(200);
    expect(service.ultima).toHaveBeenCalledWith('b1');
  });
});
