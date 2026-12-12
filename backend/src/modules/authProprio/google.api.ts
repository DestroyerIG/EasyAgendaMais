import { desafioPkce, type FluxoGoogle } from './google.rules.js';

// Chamadas ao Google para o login (sem biblioteca: só dois endpoints).

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const clienteGoogle = () => ({
  id: process.env.GOOGLE_CLIENT_ID ?? '',
  segredo: process.env.GOOGLE_CLIENT_SECRET ?? '',
  // O Google volta para o BFF do site (que guarda os cookies no domínio do site), não para a API.
  redirect:
    process.env.GOOGLE_LOGIN_REDIRECT_URI ||
    `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}/api/auth/google/callback`,
});

export const googleLoginApi = {
  urlConsentimento(fluxo: FluxoGoogle): string {
    const c = clienteGoogle();
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: c.id,
      redirect_uri: c.redirect,
      response_type: 'code',
      scope: 'openid email profile',
      state: fluxo.state,
      nonce: fluxo.nonce,
      code_challenge: desafioPkce(fluxo.verificador),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url.toString();
  },

  /** Troca o código pelo id_token. Lança se o Google recusar. */
  async trocarCodigo(code: string, verificador: string): Promise<unknown> {
    const c = clienteGoogle();
    const r = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        code_verifier: verificador,
        client_id: c.id,
        client_secret: c.segredo,
        redirect_uri: c.redirect,
        grant_type: 'authorization_code',
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(`Google respondeu ${r.status} na troca do código`);
    const corpo = (await r.json()) as { id_token?: unknown };
    return corpo.id_token;
  },
};
