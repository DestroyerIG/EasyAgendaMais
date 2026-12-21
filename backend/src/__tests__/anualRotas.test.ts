import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const estado = vi.hoisted(() => ({ papel: 'tenant_admin', cortesia: false }));
const service = vi.hoisted(() => ({ previa: vi.fn(), comprar: vi.fn(), situacao: vi.fn() }));

vi.mock('../modules/anual/anual.service.js', () => ({ anualService: service }));
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: { user?: unknown }, _res: unknown, next: () => void) => {
    req.user = { id: 'u1', role: estado.papel, businessId: 'n1' };
    next();
  },
}));
vi.mock('../middleware/subscriptionGuard.js', () => ({ requireFeature: () => (_q: unknown, _s: unknown, next: () => void) => next() }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({
  estadoContaService: { doNegocio: async () => ({ tipo: 'ativa', ...(estado.cortesia ? { cortesia: { fim: null } } : {}) }) },
}));

const { default: rotas } = await import('../modules/anual/anual.routes.js');
const app = express();
app.use(express.json());
app.use('/anual', rotas);
app.use((err: { statusCode?: number; code?: string; name?: string }, _q: unknown, res: express.Response, _n: express.NextFunction) => {
  res.status(err.name === 'ZodError' ? 400 : (err.statusCode ?? 500)).json({ code: err.code });
});

const pedido = { plan: 'basico', finalidade: 'assinar', paymentMethod: 'pix' };

describe('rotas do anual', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(estado, { papel: 'tenant_admin', cortesia: false });
    service.previa.mockResolvedValue({ valorTotal: 478.8 });
    service.comprar.mockResolvedValue({ contratoId: 'c1' });
    service.situacao.mockResolvedValue({ status: 'pago' });
  });

  it('a dona vê a prévia e compra para o próprio negócio', async () => {
    expect((await request(app).post('/anual/previa').send(pedido)).status).toBe(200);
    expect((await request(app).post('/anual').send(pedido)).status).toBe(200);
    expect(service.comprar).toHaveBeenCalledWith('n1', expect.objectContaining(pedido));
  });

  it('equipe não compra, mas consulta a situação', async () => {
    estado.papel = 'employee';
    expect((await request(app).post('/anual').send(pedido)).status).toBe(403);
    expect(service.comprar).not.toHaveBeenCalled();
    expect((await request(app).get('/anual/22222222-2222-4222-8222-222222222222')).status).toBe(200);
  });

  it('em cortesia a compra fica indisponível', async () => {
    estado.cortesia = true;
    const r = await request(app).post('/anual').send(pedido);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('EM_CORTESIA');
  });

  it('recusa pedido fora do formato', async () => {
    expect((await request(app).post('/anual').send({ ...pedido, plan: 'ouro' })).status).toBe(400);
    expect((await request(app).get('/anual/abc')).status).toBe(400);
    expect(service.comprar).not.toHaveBeenCalled();
  });
});
