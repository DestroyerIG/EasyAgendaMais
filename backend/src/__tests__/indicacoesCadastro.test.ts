import { vi, describe, it, expect, beforeEach } from 'vitest';

// Cadastro (e-mail e Google) levando a indicação até o negócio novo.
const repo = vi.hoisted(() => ({
  findUserByGoogleSub: vi.fn(),
  vincularGoogleSub: vi.fn(),
  findUserByEmailIncludingBlocked: vi.fn(),
  findAnyUserByEmail: vi.fn(),
  findUserByEmailForSync: vi.fn(),
  findBusinessByEmailForUpdate: vi.fn(),
  findBusinessById: vi.fn(),
  findPendingRegistrationForReconciliation: vi.fn(),
  createBusiness: vi.fn(),
  upsertTenantAdminUser: vi.fn(),
  upsertPendingRegistration: vi.fn(),
  markEmailAsVerifiedWithSupabaseIdentity: vi.fn(),
  completePendingRegistration: vi.fn(),
}));
const indicacoes = vi.hoisted(() => ({ guardarNoPendente: vi.fn(), registrarDoCadastro: vi.fn() }));
vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../repositories/authRepository.js', () => ({ authRepository: repo }));
vi.mock('../repositories/refreshTokenRepository.js', () => ({
  refreshTokenRepository: { saveRefreshToken: vi.fn(), revokeUserRefreshTokens: vi.fn() },
}));
vi.mock('../modules/authProprio/codigos.service.js', () => ({ codigosService: { emitir: vi.fn(), consumir: vi.fn() } }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: indicacoes }));

const { authService } = await import('../services/authService.js');
const { registerSchema, googleCompletarSchema } = await import('../validators/schemas/authSchemas.js');

const res = { cookie: vi.fn() } as never;
const dados = { businessName: 'Studio', ownerName: 'Bia', whatsapp: '11977776666', cpfCnpj: '52998224725', desiredPlan: 'basico' };
const pendente = {
  id: 'pend-1', email: 'bia@x.com', business_name: 'Studio', owner_name: 'Bia', whatsapp: '11977776666',
  cpf_cnpj: '52998224725', desired_plan: 'basico', password_hash: 'x', status: 'pending',
};
const usuario = { id: 'u1', business_id: 'biz-1', email: 'bia@x.com', role: 'tenant_admin', plan: 'basico', subscription_status: 'trialing' };
const google = { sub: 's1', email: 'bia@x.com', nome: 'Bia' };

beforeEach(() => {
  vi.resetAllMocks();
  repo.upsertPendingRegistration.mockResolvedValue({ id: 'pend-1' });
  repo.findPendingRegistrationForReconciliation.mockResolvedValue(pendente);
  repo.createBusiness.mockResolvedValue({ id: 'biz-1' });
  repo.findBusinessById.mockResolvedValue({ id: 'biz-1', subscription_status: 'trialing' });
  repo.upsertTenantAdminUser.mockResolvedValue({ id: 'u1', business_id: 'biz-1' });
});

describe('cadastro com indicação', () => {
  it('por e-mail: guarda o código no cadastro pendente', async () => {
    await authService.register(res, { ...dados, email: 'bia@x.com', password: 'Esmalte7Azul', codigoIndicacao: 'ana', origemIndicacao: 'link' });
    expect(indicacoes.guardarNoPendente).toHaveBeenCalledWith('pend-1', 'ana', 'link');
  });

  it('pelo Google: guarda e, com o negócio criado, registra', async () => {
    repo.findUserByEmailIncludingBlocked.mockResolvedValueOnce(null).mockResolvedValue(usuario);
    await authService.completarCadastroGoogle(res, google, { ...dados, codigoIndicacao: 'ana', origemIndicacao: 'codigo' });
    expect(indicacoes.guardarNoPendente).toHaveBeenCalledWith('pend-1', 'ana', 'codigo');
    expect(indicacoes.registrarDoCadastro).toHaveBeenCalledWith({
      pendenteId: 'pend-1', businessId: 'biz-1', email: 'bia@x.com', whatsapp: '11977776666', cpfCnpj: '52998224725',
    });
  });

  it('negócio que já existia não ganha indicação', async () => {
    repo.findUserByEmailIncludingBlocked.mockResolvedValueOnce(null).mockResolvedValue(usuario);
    repo.findBusinessByEmailForUpdate.mockResolvedValue({ id: 'biz-1' });
    await authService.completarCadastroGoogle(res, google, { ...dados, codigoIndicacao: 'ana' });
    expect(indicacoes.registrarDoCadastro).not.toHaveBeenCalled();
  });
});

describe('validação do corpo', () => {
  const corpo = { ...dados, email: 'bia@x.com', password: 'Esmalte7Azul' };
  it('aceita código e origem', () => {
    expect(registerSchema.parse({ ...corpo, codigoIndicacao: 'ana', origemIndicacao: 'link' })).toMatchObject({ codigoIndicacao: 'ana', origemIndicacao: 'link' });
  });
  it('valor inválido é ignorado, nunca barra o cadastro', () => {
    const r = googleCompletarSchema.parse({ ...dados, cadastro: 'x'.repeat(30), codigoIndicacao: 'a'.repeat(200), origemIndicacao: 'outro' });
    expect(r.codigoIndicacao).toBeUndefined();
    expect(r.origemIndicacao).toBeUndefined();
  });
});
