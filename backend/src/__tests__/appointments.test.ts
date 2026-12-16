import { vi, describe, it, expect, beforeEach } from 'vitest';

// ===================== MOCKS =====================

const mockQuery = vi.hoisted(() => vi.fn());
const mockRelease = vi.hoisted(() => vi.fn());
const mockClientQuery = vi.hoisted(() => vi.fn());

vi.mock('../config/database.js', () => ({
  default: { query: mockQuery, end: vi.fn() },
}));

vi.mock('../utils/logger.js', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

vi.mock('../services/whatsappClient.js', () => ({
  initWhatsApp: vi.fn(), getWhatsAppStatus: vi.fn(), getWhatsAppClient: vi.fn(),
  connectWhatsApp: vi.fn(), disconnectWhatsApp: vi.fn(), getWhatsAppQrCode: vi.fn(),
  sendWhatsAppText: vi.fn(), refreshWhatsAppStatus: vi.fn(),
  logoutWhatsApp: vi.fn(), restartWhatsApp: vi.fn(),
}));

vi.mock('../services/whatsapp/index.js', () => ({
  handleWebhook: vi.fn(), handleIncomingMessage: vi.fn(), sendWhatsAppMessage: vi.fn(),
}));

vi.mock('../services/cronService.js', () => ({
  startReminderCron: vi.fn(),
}));

// Mock appointmentRepository
const mockAppointmentRepo = {
  getClient: vi.fn().mockResolvedValue({ query: mockClientQuery, release: mockRelease }),
  findAll: vi.fn(),
  findById: vi.fn(),
  findByIdForUpdate: vi.fn(),
  create: vi.fn(),
  updateStatus: vi.fn(),
  validateEntityOwnership: vi.fn(),
  findConflict: vi.fn(),
  getBookedRanges: vi.fn(),
  getProfessionalBreak: vi.fn().mockResolvedValue(null),
};

vi.mock('../repositories/appointmentRepository.js', () => ({
  appointmentRepository: mockAppointmentRepo,
}));

// Mocks de repositórios transitivos usados pelo appointmentService
vi.mock('../repositories/serviceRepository.js', () => ({
  serviceRepository: {
    findPrice: vi.fn().mockResolvedValue(null),
    findDuration: vi.fn().mockResolvedValue(null),
    findAllActive: vi.fn().mockResolvedValue([]),
    create: vi.fn(), update: vi.fn(), softDelete: vi.fn(),
  },
}));

vi.mock('../repositories/clientRepository.js', () => ({
  clientRepository: {
    updateLastVisit: vi.fn().mockResolvedValue(null),
    findAll: vi.fn().mockResolvedValue([]),
    findById: vi.fn(), create: vi.fn(), update: vi.fn(), softDelete: vi.fn(),
  },
}));

vi.mock('../repositories/financeRepository.js', () => ({
  financeRepository: {
    createEarning: vi.fn().mockResolvedValue(null),
    getSummary: vi.fn(), getExpenses: vi.fn(),
    createExpense: vi.fn(), updateExpense: vi.fn(), deleteExpense: vi.fn(),
  },
}));

// Mock authRepository para que auth middleware funcione
vi.mock('../repositories/authRepository.js', () => ({
  authRepository: {
    getClient: vi.fn().mockResolvedValue({ query: mockClientQuery, release: mockRelease }),
    findUserByEmail: vi.fn(),
    saveRefreshToken: vi.fn(),
    revokeUserRefreshTokens: vi.fn(),
    findValidRefreshToken: vi.fn(),
  },
}));

const mockBillingContext = vi.hoisted(() => ({
  current: {
    business_id: 'bbshop-uuid',
    subscription_status: 'active' as string,
    plan: 'profissional' as string,
    payment_method: 'card',
    stripe_subscription_id: 'sub_test',
    stripe_customer_id: 'cus_test',
  },
}));

vi.mock('../repositories/subscriptionRepository.js', () => ({
  subscriptionRepository: {
    getBusinessBillingContext: vi.fn(async () => ({ ...mockBillingContext.current })),
  },
}));

const mockAppointmentFindMany = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const mockCobrancaFindMany = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const mockAppointmentFindFirst = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const mockAppointmentCreate = vi.hoisted(() => vi.fn().mockResolvedValue({ id: 'apt-uuid' }));
const mockAppointmentUpdate = vi.hoisted(() => vi.fn().mockResolvedValue({ id: 'apt-uuid' }));
const mockAppointmentUpdateMany = vi.hoisted(() => vi.fn().mockResolvedValue({ count: 1 }));

vi.mock('../config/prisma.js', () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([]),
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn(async (cb: unknown) => {
      if (typeof cb === 'function') return (cb as (tx: unknown) => unknown)((await import('../config/prisma.js')).prisma);
      return cb;
    }),
    $connect: vi.fn().mockResolvedValue(undefined),
    $disconnect: vi.fn().mockResolvedValue(undefined),
    appointment: {
      findMany: mockAppointmentFindMany,
      findFirst: mockAppointmentFindFirst,
      create: mockAppointmentCreate,
      update: mockAppointmentUpdate,
      updateMany: mockAppointmentUpdateMany,
    },
    cobrancaSinal: { findMany: mockCobrancaFindMany },
    client: { findFirst: vi.fn().mockResolvedValue({ id: 'client-uuid' }) },
    professional: { findFirst: vi.fn().mockResolvedValue({ id: 'professional-uuid', available: true }) },
    service: { findFirst: vi.fn().mockResolvedValue({ id: 'service-uuid', durationMinutes: 30, price: 30 }) },
    earning: { create: vi.fn().mockResolvedValue({ id: 'earning-uuid' }) },
  },
}));

// ===================== IMPORTS =====================

const { ConflictError } = await import('../utils/errors.js');
const jwt = (await import('jsonwebtoken')).default;
const { createTestApp } = await import('./helpers/testApp.js');
const supertest = (await import('supertest')).default;

const app = createTestApp();
const request = supertest(app);

// ===================== HELPERS =====================

const JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const createAuthHeader = ({
  plan = 'basico',
  subscriptionStatus = 'active',
}: { plan?: string; subscriptionStatus?: string } = {}) => {
  // Middleware reads subscription_status from DB (mocked) — not JWT.
  // Mutate the shared billing context so the same JWT shape works for both
  // active and incomplete cases.
  mockBillingContext.current.subscription_status = subscriptionStatus;
  mockBillingContext.current.plan = plan;
  const authToken = jwt.sign(
    {
      userId: 'user-uuid',
      businessId: 'bbshop-uuid',
      email: 'test@test.com',
      plan,
      role: 'admin',
      subscriptionStatus,
    },
    JWT_SECRET,
    { expiresIn: '15m' }
  );

  return { Authorization: `Bearer ${authToken}` };
};

const authHeader = createAuthHeader();

const resetMocks = () => {
  vi.clearAllMocks();
  mockClientQuery.mockResolvedValue({ rows: [] });
  mockBillingContext.current.subscription_status = 'active';
  mockBillingContext.current.plan = 'profissional';
  mockAppointmentFindMany.mockResolvedValue([]);
  mockAppointmentFindFirst.mockResolvedValue(null);
  mockCobrancaFindMany.mockResolvedValue([]);
  mockAppointmentCreate.mockResolvedValue({ id: 'apt-uuid' });
  mockAppointmentUpdate.mockResolvedValue({ id: 'apt-uuid' });
};

// ===================== TESTS =====================

describe('Appointments API — /api/v1/appointments', () => {
  beforeEach(resetMocks);

  describe('GET /api/v1/appointments', () => {
    it('deve retornar 401 sem autenticação', async () => {
      const res = await request.get('/api/v1/appointments');
      expect(res.status).toBe(401);
    });

    it('deve listar agendamentos com autenticação', async () => {
      mockAppointmentRepo.findAll.mockResolvedValue([
        { id: 'apt-1', date: '2026-03-10', time: '09:00', status: 'confirmado' },
      ]);

      const res = await request.get('/api/v1/appointments').set(authHeader);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('deve bloquear acesso quando assinatura está incomplete', async () => {
      const res = await request
        .get('/api/v1/appointments')
        .set(createAuthHeader({ subscriptionStatus: 'incomplete' }));

      expect(res.status).toBe(402);
      expect(res.body.success).toBe(false);
      // Auth middleware now returns SUBSCRIPTION_REQUIRED before reaching the
      // feature guard when the underlying status is not active/trialing.
      expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED');
      expect(mockAppointmentRepo.findAll).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/appointments/pending-payment', () => {
    const reserva = (id: string) => ({
      id, date: new Date('2026-10-24T00:00:00Z'), time: new Date('1970-01-01T14:00:00Z'), status: 'aguardando_pagamento',
      client: { name: 'Mariana', phone: '83999990000' }, service: { name: 'Corte', price: 50 }, professional: { name: 'Camila' },
    });

    it('cobranca_automatica é true com cobrança pendente e false sem ela', async () => {
      mockAppointmentFindMany.mockResolvedValue([reserva('apt-1'), reserva('apt-2')]);
      mockCobrancaFindMany.mockResolvedValue([{ appointmentId: 'apt-1' }]);

      const res = await request.get('/api/v1/appointments/pending-payment').set(authHeader);

      expect(res.status).toBe(200);
      expect(res.body.data.map((d: { id: string; cobranca_automatica: boolean }) => [d.id, d.cobranca_automatica]))
        .toEqual([['apt-1', true], ['apt-2', false]]);
      expect(mockCobrancaFindMany).toHaveBeenCalledTimes(1);
      expect(mockCobrancaFindMany.mock.calls[0][0].where).toMatchObject({
        businessId: 'bbshop-uuid', situacao: 'pendente', appointmentId: { in: ['apt-1', 'apt-2'] },
      });
    });

    it('lista vazia não consulta as cobranças', async () => {
      const res = await request.get('/api/v1/appointments/pending-payment').set(authHeader);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(mockCobrancaFindMany).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/appointments', () => {
    const validBody = {
      clientId: '550e8400-e29b-41d4-a716-446655440001',
      professionalId: '550e8400-e29b-41d4-a716-446655440002',
      serviceId: '550e8400-e29b-41d4-a716-446655440003',
      date: '2026-04-15',
      time: '09:00',
    };

    it('deve criar agendamento com sucesso (201)', async () => {
      mockAppointmentRepo.validateEntityOwnership.mockResolvedValue(
        { client_ok: '1', professional_ok: '1', service_ok: '1' }
      );
      mockAppointmentRepo.findConflict.mockResolvedValue(null);
      mockAppointmentRepo.create.mockResolvedValue(
        { id: 'apt-new', ...validBody, status: 'confirmado' }
      );
      mockClientQuery.mockResolvedValue({ rows: [] });

      const res = await request.post('/api/v1/appointments').set(authHeader).send(validBody);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    it('deve retornar 400 com dados inválidos (clientId não UUID)', async () => {
      const res = await request.post('/api/v1/appointments').set(authHeader).send({
        ...validBody,
        clientId: 'not-a-uuid',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('deve retornar 400 com data em formato inválido', async () => {
      const res = await request.post('/api/v1/appointments').set(authHeader).send({
        ...validBody,
        date: '../2026',
      });

      expect(res.status).toBe(400);
    });

    it('deve retornar 409 ao conflitar horário', async () => {
      mockAppointmentRepo.validateEntityOwnership.mockResolvedValue(
        { client_ok: '1', professional_ok: '1', service_ok: '1' }
      );
      mockAppointmentRepo.findConflict.mockResolvedValue({ id: 'existing-apt' });
      const inicio = new Date(`1970-01-01T${validBody.time}:00Z`);
      mockAppointmentFindMany.mockResolvedValueOnce([{ time: inicio, service: { durationMinutes: 30 } }]);
      mockClientQuery.mockResolvedValue({ rows: [] });

      const res = await request.post('/api/v1/appointments').set(authHeader).send(validBody);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });
  });

  describe('PUT /api/v1/appointments/:id/status', () => {
    it('recusa concluir direto: só a comanda conclui (409)', async () => {
      mockAppointmentRepo.findByIdForUpdate = vi.fn().mockResolvedValue(
        { id: '550e8400-e29b-41d4-a716-446655440001', status: 'confirmado', service_id: 's1', client_id: 'c1', date: '2026-04-15' }
      );
      mockAppointmentRepo.updateStatus = vi.fn().mockResolvedValue(
        { id: '550e8400-e29b-41d4-a716-446655440001', status: 'concluido' }
      );
      // New module reads/writes appointments via prisma directly.
      mockAppointmentFindFirst.mockResolvedValue({
        id: '550e8400-e29b-41d4-a716-446655440001',
        status: 'confirmado',
        serviceId: 's1',
        clientId: 'c1',
        date: '2026-04-15',
      });
      mockAppointmentUpdate.mockResolvedValue({
        id: '550e8400-e29b-41d4-a716-446655440001',
        status: 'concluido',
      });
      mockClientQuery.mockResolvedValue({ rows: [] });

      const res = await request
        .put('/api/v1/appointments/550e8400-e29b-41d4-a716-446655440001/status')
        .set(authHeader)
        .send({ status: 'concluido' });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });

    it('deve retornar 400 com status inválido', async () => {
      const res = await request
        .put('/api/v1/appointments/550e8400-e29b-41d4-a716-446655440001/status')
        .set(authHeader)
        .send({ status: 'invalido' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});

// Keep ConflictError imported to avoid unused import warning
void ConflictError;
