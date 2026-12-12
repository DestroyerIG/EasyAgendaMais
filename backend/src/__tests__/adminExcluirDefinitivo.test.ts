import { vi, describe, it, beforeEach, expect } from 'vitest';
import express from 'express';

const adminRepo = vi.hoisted(() => ({ dadosParaExclusao: vi.fn(), excluirNegocioDefinitivo: vi.fn() }));
const audit = vi.hoisted(() => ({ logAdminAction: vi.fn(), safeLogFailure: vi.fn() }));
const assinaturas = vi.hoisted(() => ({ getBusinessBillingContext: vi.fn() }));
const asaas = vi.hoisted(() => ({ cancelSubscription: vi.fn() }));
const supabase = vi.hoisted(() => ({ deleteUserById: vi.fn() }));
const usuarioLogado = vi.hoisted(() => ({ atual: { userId: 'u1', businessId: null as string | null, role: 'platform_admin' } }));

vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../repositories/adminRepository.js', () => ({ adminRepository: adminRepo }));
vi.mock('../services/auditLogService.js', () => ({ auditLogService: audit }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: assinaturas }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../services/supabaseAuthService.js', () => ({ supabaseAuthService: supabase }));
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = usuarioLogado.atual;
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
const url = `/api/v1/admin/tenants/${ID}/definitivo`;
const corpo = { confirmation: 'CONFIRM', email: ' Dono@Negocio.com ', reason: 'Quer se cadastrar de novo' };

beforeEach(() => {
  vi.clearAllMocks();
  usuarioLogado.atual = { userId: 'u1', businessId: null, role: 'platform_admin' };
  adminRepo.dadosParaExclusao.mockResolvedValue({
    id: ID,
    nome: 'Barbearia',
    email: 'dono@negocio.com',
    usuarios: [
      { id: 'a', email: 'dono@negocio.com', supabaseUserId: 'sb-a' },
      { id: 'b', email: 'pro@negocio.com', supabaseUserId: 'sb-b' },
      { id: 'c', email: 'antigo@negocio.com', supabaseUserId: null },
    ],
  });
  adminRepo.excluirNegocioDefinitivo.mockResolvedValue(true);
  assinaturas.getBusinessBillingContext.mockResolvedValue({ provider_subscription_id: 'sub_1' });
  asaas.cancelSubscription.mockResolvedValue({ canceled: true });
  supabase.deleteUserById.mockResolvedValue(undefined);
});

describe('DELETE /admin/tenants/:id/definitivo', () => {
  it('cancela a assinatura, apaga o negócio e as identidades e grava a auditoria', async () => {
    const res = await request.delete(url).send(corpo);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ tenantId: ID, identidadesNaoApagadas: 0 });
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_1');
    expect(adminRepo.excluirNegocioDefinitivo).toHaveBeenCalledWith(ID, [
      'dono@negocio.com', 'pro@negocio.com', 'antigo@negocio.com',
    ]);
    expect(supabase.deleteUserById.mock.calls).toEqual([['sb-a'], ['sb-b']]);
    expect(asaas.cancelSubscription.mock.invocationCallOrder[0])
      .toBeLessThan(adminRepo.excluirNegocioDefinitivo.mock.invocationCallOrder[0]);
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({
      actionType: 'TENANT_HARD_DELETED',
      details: expect.objectContaining({ businessId: ID, email: 'dono@negocio.com', assinaturaCancelada: true }),
    }));
    expect(audit.logAdminAction.mock.calls[0][0].targetBusinessId).toBeUndefined();
  });

  it('sem assinatura no gateway, apaga sem chamar o Asaas', async () => {
    assinaturas.getBusinessBillingContext.mockResolvedValue({ provider_subscription_id: null });
    const res = await request.delete(url).send(corpo);
    expect(res.status).toBe(200);
    expect(asaas.cancelSubscription).not.toHaveBeenCalled();
    expect(adminRepo.excluirNegocioDefinitivo).toHaveBeenCalled();
  });

  it('recusa e-mail diferente do negócio sem apagar nada', async () => {
    const res = await request.delete(url).send({ ...corpo, email: 'outro@negocio.com' });
    expect(res.status).toBe(400);
    expect(asaas.cancelSubscription).not.toHaveBeenCalled();
    expect(adminRepo.excluirNegocioDefinitivo).not.toHaveBeenCalled();
  });

  it('exige o e-mail no corpo', async () => {
    const res = await request.delete(url).send({ confirmation: 'CONFIRM', reason: 'teste' });
    expect(res.status).toBe(400);
    expect(adminRepo.dadosParaExclusao).not.toHaveBeenCalled();
  });

  it('se o Asaas falhar ao cancelar, não apaga o negócio', async () => {
    asaas.cancelSubscription.mockRejectedValue(new Error('Asaas fora'));
    const res = await request.delete(url).send(corpo);
    expect(res.status).toBe(500);
    expect(adminRepo.excluirNegocioDefinitivo).not.toHaveBeenCalled();
    expect(supabase.deleteUserById).not.toHaveBeenCalled();
  });

  it('assinatura que o Asaas não conhece (ID antigo) não impede a exclusão', async () => {
    const { AppError } = await import('../utils/errors.js');
    asaas.cancelSubscription.mockRejectedValue(new AppError('Erro Asaas (DELETE /subscriptions/sub_x)', 404, 'ASAAS_SUBSCRIPTION_CANCEL_ERROR'));
    const res = await request.delete(url).send(corpo);
    expect(res.status).toBe(200);
    expect(adminRepo.excluirNegocioDefinitivo).toHaveBeenCalled();
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({
      details: expect.objectContaining({ assinaturaCancelada: false, assinaturaInexistenteNoAsaas: true }),
    }));
  });

  it('negócio inexistente responde 404', async () => {
    adminRepo.dadosParaExclusao.mockResolvedValue(null);
    const res = await request.delete(url).send(corpo);
    expect(res.status).toBe(404);
  });

  it('não deixa excluir o negócio da própria conta', async () => {
    usuarioLogado.atual = { userId: 'u1', businessId: ID, role: 'platform_admin' };
    const res = await request.delete(url).send(corpo);
    expect(res.status).toBe(403);
    expect(adminRepo.excluirNegocioDefinitivo).not.toHaveBeenCalled();
  });

  it('identidade que falha no Supabase não desfaz a exclusão e volta na contagem', async () => {
    supabase.deleteUserById.mockImplementation(async (id: string) => {
      if (id === 'sb-b') throw new Error('Supabase fora');
    });
    const res = await request.delete(url).send(corpo);
    expect(res.status).toBe(200);
    expect(res.body.data.identidadesNaoApagadas).toBe(1);
  });
});
