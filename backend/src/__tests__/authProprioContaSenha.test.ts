import { vi, describe, it, beforeEach, expect } from 'vitest';
import bcrypt from 'bcryptjs';

// Troca de senha na tela da conta, conferida no banco (sem Supabase).

const settingsRepo = vi.hoisted(() => ({ findAccountUserById: vi.fn(), updateUserPassword: vi.fn() }));
const cliente = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));

vi.mock('../repositories/businessSettingsRepository.js', () => ({ businessSettingsRepository: settingsRepo }));
vi.mock('../repositories/authRepository.js', () => ({ authRepository: { getClient: vi.fn(async () => cliente) } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { businessSettingsService } = await import('../services/businessSettingsService.js');

const dona = { businessId: 'shop-1', userId: 'user-1', role: 'tenant_admin' };
const hashAtual = await bcrypt.hash('SenhaAtual1', 4);

beforeEach(() => {
  vi.clearAllMocks();
  settingsRepo.findAccountUserById.mockResolvedValue({ userId: 'user-1', email: 'dona@x.com', passwordHash: hashAtual });
  settingsRepo.updateUserPassword.mockResolvedValue(true);
  cliente.query.mockResolvedValue(undefined);
});

describe('businessSettingsService.updatePassword', () => {
  it('com a senha atual certa, grava o hash bcrypt da nova', async () => {
    const r = await businessSettingsService.updatePassword(dona as never, { currentPassword: 'SenhaAtual1', newPassword: 'SenhaNova2' } as never);

    expect(r.message).toBe('Senha alterada com sucesso.');
    const [, , hash] = settingsRepo.updateUserPassword.mock.calls[0];
    expect(await bcrypt.compare('SenhaNova2', hash)).toBe(true);
    expect(cliente.query).toHaveBeenCalledWith('COMMIT');
  });

  it('senha atual errada: recusa sem gravar', async () => {
    await expect(
      businessSettingsService.updatePassword(dona as never, { currentPassword: 'Errada123', newPassword: 'SenhaNova2' } as never)
    ).rejects.toMatchObject({ message: 'Senha atual incorreta' });
    expect(settingsRepo.updateUserPassword).not.toHaveBeenCalled();
  });

  it('nova igual à atual: recusa', async () => {
    await expect(
      businessSettingsService.updatePassword(dona as never, { currentPassword: 'SenhaAtual1', newPassword: 'SenhaAtual1' } as never)
    ).rejects.toMatchObject({ message: 'Nova senha inválida' });
    expect(settingsRepo.updateUserPassword).not.toHaveBeenCalled();
  });

  it('conta só do Google (sem senha) não troca por aqui', async () => {
    settingsRepo.findAccountUserById.mockResolvedValue({ userId: 'user-1', email: 'dona@x.com', passwordHash: 'supabase:abc' });
    await expect(
      businessSettingsService.updatePassword(dona as never, { currentPassword: 'qualquer', newPassword: 'SenhaNova2' } as never)
    ).rejects.toMatchObject({ message: 'Senha atual incorreta' });
    expect(settingsRepo.updateUserPassword).not.toHaveBeenCalled();
  });
});
