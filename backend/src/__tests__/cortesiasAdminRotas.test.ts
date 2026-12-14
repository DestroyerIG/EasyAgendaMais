import { vi, describe, it, beforeEach, expect } from 'vitest';
import express from 'express';

const cortesias = vi.hoisted(() => ({
  conceder: vi.fn(), renovar: vi.fn(), encerrar: vi.fn(), doNegocio: vi.fn(), vencerExpiradas: vi.fn(),
}));
const papel = vi.hoisted(() => ({ role: 'platform_admin' }));

vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../modules/cortesias/cortesias.service.js', () => ({ cortesiasService: cortesias }));
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { userId: 'u1', businessId: null, role: papel.role };
    next();
  },
}));

const router = (await import('../routes/admin.js')).default;
const { errorHandler } = await import('../middleware/errorHandler.js');
const supertest = (await import('supertest')).default;

const app = express();
app.use(express.json());
app.use('/api/v1/admin', router);
app.use(errorHandler);
const request = supertest(app);

const ID = '11111111-1111-4111-8111-111111111111';
const corpo = { confirmation: 'CONFIRM', reason: 'Embaixadora aprovada', plano: 'profissional', prazoMeses: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  papel.role = 'platform_admin';
  cortesias.conceder.mockResolvedValue({ id: 'c1' });
  cortesias.renovar.mockResolvedValue({ id: 'c2' });
  cortesias.encerrar.mockResolvedValue(undefined);
});

describe('POST /admin/tenants/:id/cortesia', () => {
  it('concede com plano, prazo e motivo', async () => {
    const res = await request.post(`/api/v1/admin/tenants/${ID}/cortesia`).send(corpo);
    expect(res.status).toBe(201);
    expect(cortesias.conceder).toHaveBeenCalledWith(
      ID, expect.objectContaining({ plano: 'profissional', prazoMeses: 3, reason: 'Embaixadora aprovada' }),
      expect.objectContaining({ userId: 'u1' }), expect.anything(),
    );
  });

  it('sem prazo é null', async () => {
    await request.post(`/api/v1/admin/tenants/${ID}/cortesia`).send({ ...corpo, prazoMeses: null });
    expect(cortesias.conceder.mock.calls[0][1].prazoMeses).toBeNull();
  });

  it('sem confirmação ou com prazo fora da lista: 400', async () => {
    expect((await request.post(`/api/v1/admin/tenants/${ID}/cortesia`).send({ ...corpo, confirmation: undefined })).status).toBe(400);
    expect((await request.post(`/api/v1/admin/tenants/${ID}/cortesia`).send({ ...corpo, prazoMeses: 2 })).status).toBe(400);
    expect(cortesias.conceder).not.toHaveBeenCalled();
  });

  it('dono de negócio não acessa: 403', async () => {
    papel.role = 'tenant_admin';
    expect((await request.post(`/api/v1/admin/tenants/${ID}/cortesia`).send(corpo)).status).toBe(403);
  });
});

describe('renovar e encerrar', () => {
  it('renova com prazo e motivo', async () => {
    const res = await request.post(`/api/v1/admin/tenants/${ID}/cortesia/renovar`)
      .send({ confirmation: 'CONFIRM', reason: 'Trouxe 3 pagantes', prazoMeses: 6 });
    expect(res.status).toBe(200);
    expect(cortesias.renovar.mock.calls[0][1]).toMatchObject({ prazoMeses: 6, reason: 'Trouxe 3 pagantes' });
  });

  it('encerra com motivo', async () => {
    const res = await request.post(`/api/v1/admin/tenants/${ID}/cortesia/encerrar`)
      .send({ confirmation: 'CONFIRM', reason: 'Saiu do programa' });
    expect(res.status).toBe(200);
    expect(cortesias.encerrar.mock.calls[0][1]).toMatchObject({ reason: 'Saiu do programa' });
  });

  it('encerrar sem motivo: 400', async () => {
    expect((await request.post(`/api/v1/admin/tenants/${ID}/cortesia/encerrar`).send({ confirmation: 'CONFIRM' })).status).toBe(400);
  });
});
