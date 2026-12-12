import { describe, it, expect } from 'vitest';
import { shouldSkipRefreshByUrl } from '@/lib/api';

describe('refresh automático', () => {
  it('não tenta renovar a sessão nas rotas de login', () => {
    expect(shouldSkipRefreshByUrl('/auth/google/cadastro')).toBe(true);
    expect(shouldSkipRefreshByUrl('/auth/google/completar')).toBe(true);
    expect(shouldSkipRefreshByUrl('/auth/confirmar-email')).toBe(true);
    expect(shouldSkipRefreshByUrl('/auth/redefinir-senha')).toBe(true);
    expect(shouldSkipRefreshByUrl('/auth/me')).toBe(false);
    expect(shouldSkipRefreshByUrl('/appointments')).toBe(false);
  });
});

describe('páginas públicas do login com Google', () => {
  it('o retorno do Google e o completar cadastro não exigem sessão', async () => {
    const { isPublicAuthPath } = await import('@/lib/publicRoutes');
    expect(isPublicAuthPath('/auth/callback')).toBe(true);
    expect(isPublicAuthPath('/cadastro/completar')).toBe(true);
    // A confirmação do e-mail abre a sessão; sem ser pública, o 401 do /auth/me mandaria ao login no meio.
    expect(isPublicAuthPath('/verificar-email')).toBe(true);
  });
});
