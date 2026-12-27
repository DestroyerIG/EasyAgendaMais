import { vi, describe, it, beforeEach, expect } from 'vitest';
import express from 'express';

const mockConnectWhatsApp = vi.hoisted(() => vi.fn());
const mockConnectComCodigo = vi.hoisted(() => vi.fn());
const mockReconnect = vi.hoisted(() => vi.fn());
const mockStatusByInstance = vi.hoisted(() => vi.fn());

vi.mock('../services/whatsapp/whatsappSessionService.js', () => ({ deleteSession: vi.fn() }));
vi.mock('../services/whatsapp/whatsappInstanceService.js', () => ({
  getBusinessWhatsAppInstanceContext: vi.fn(async () => ({ id: 'tenant-1', whatsappInstanceName: 'instance-1' })),
}));
vi.mock('../services/whatsapp/index.js', () => ({ handleIncomingMessage: vi.fn(), sendWhatsAppMessage: vi.fn() }));

vi.mock('../services/whatsappClient.js', () => ({
  getWhatsAppStatus: vi.fn(() => ({ status: 'disconnected' })),
  getWhatsAppStatusByInstance: mockStatusByInstance,
  getConnectedNumberCached: vi.fn(() => null),
  connectWhatsApp: mockConnectWhatsApp,
  connectWhatsAppComCodigo: mockConnectComCodigo,
  reconnectWhatsApp: mockReconnect,
  disconnectWhatsApp: vi.fn(),
  getWhatsAppQrCode: vi.fn(),
  sendWhatsAppText: vi.fn(),
  refreshWhatsAppStatus: vi.fn(),
  logoutWhatsApp: vi.fn(),
  restartWhatsApp: vi.fn(),
  initializeWhatsAppInstance: vi.fn(),
  getWhatsAppHealthStats: vi.fn(),
}));

vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: unknown }).user = {
      userId: 'user-1', businessId: 'tenant-1', email: 'tenant@test.com', plan: 'premium', role: 'tenant_admin',
    };
    next();
  },
}));
vi.mock('../middleware/rbac.js', () => ({
  requireTenantRoles: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
vi.mock('../middleware/subscriptionGuard.js', () => ({
  requireFeature: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
vi.mock('../config/database.js', () => ({ default: { query: vi.fn() } }));
vi.mock('../utils/logger.js', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../config/prisma.js', () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'tenant-1', name: 'Studio', whatsapp_instance_name: 'instance-1' }]),
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn(async (cb: unknown) => (typeof cb === 'function' ? (cb as (tx: unknown) => unknown)({}) : cb)),
    business: {
      findFirst: vi.fn().mockResolvedValue({ id: 'tenant-1', name: 'Studio', whatsappInstanceName: 'instance-1' }),
      findUnique: vi.fn().mockResolvedValue({ id: 'tenant-1', name: 'Studio', whatsappInstanceName: 'instance-1' }),
    },
  },
}));

const router = (await import('../routes/whatsapp.js')).default;
const supertest = (await import('supertest')).default;

const app = express();
app.use(express.json());
app.use('/api/v1/whatsapp', router);
const request = supertest(app);

describe('rotas de conexão do WhatsApp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStatusByInstance.mockReturnValue({ status: 'pairing', qrCode: 'data:image/png;base64,abc' });
  });

  it('POST /connect sem número segue pelo QR, sem pairingCode', async () => {
    mockConnectWhatsApp.mockResolvedValue(true);
    const resposta = await request.post('/api/v1/whatsapp/connect').send({});
    expect(resposta.status).toBe(200);
    expect(mockConnectWhatsApp).toHaveBeenCalledWith({ businessId: 'tenant-1' });
    expect(mockConnectComCodigo).not.toHaveBeenCalled();
    expect(resposta.body.data.pairingCode).toBeUndefined();
  });

  it('POST /connect com número põe o 55 e devolve o pairingCode', async () => {
    mockConnectComCodigo.mockResolvedValue({ ok: true, pairingCode: 'ABCD1234' });
    const resposta = await request.post('/api/v1/whatsapp/connect').send({ numero: '(83) 98120-4000' });
    expect(resposta.status).toBe(200);
    expect(mockConnectComCodigo).toHaveBeenCalledWith({ businessId: 'tenant-1' }, '5583981204000');
    expect(resposta.body.data.pairingCode).toBe('ABCD1234');
  });

  it('POST /connect com número inválido responde 400 sem chamar a Evolution', async () => {
    const resposta = await request.post('/api/v1/whatsapp/connect').send({ numero: '1234' });
    expect(resposta.status).toBe(400);
    expect(resposta.body.error.code).toBe('WHATSAPP_NUMERO_INVALIDO');
    expect(mockConnectComCodigo).not.toHaveBeenCalled();
  });

  it('POST /connect com número sem código da Evolution responde 502', async () => {
    mockConnectComCodigo.mockResolvedValue({ ok: true, pairingCode: null });
    const resposta = await request.post('/api/v1/whatsapp/connect').send({ numero: '83981204000' });
    expect(resposta.status).toBe(502);
    expect(resposta.body.error.code).toBe('WHATSAPP_CODIGO_INDISPONIVEL');
  });

  it('POST /reconnect devolve o resultado e o status', async () => {
    mockReconnect.mockResolvedValue('reconectado');
    mockStatusByInstance.mockReturnValue({ status: 'connected', connectedNumber: '5583981204000' });
    const resposta = await request.post('/api/v1/whatsapp/reconnect');
    expect(resposta.status).toBe(200);
    expect(mockReconnect).toHaveBeenCalledWith({ businessId: 'tenant-1' });
    expect(resposta.body.data).toMatchObject({ resultado: 'reconectado', status: 'connected' });
  });
});
