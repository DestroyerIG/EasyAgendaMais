import type { CookieOptions, NextFunction, Request, Response } from 'express';
import { authService } from '../../services/authService.js';
import { emailService } from '../../services/emailService.js';
import { sendSuccess } from '../../utils/response.js';
import { AppError } from '../../utils/errors.js';
import logger from '../../utils/logger.js';
import { clienteGoogle, googleLoginApi } from './google.api.js';
import {
  VALIDADE_CADASTRO_MS,
  VALIDADE_FLUXO_MS,
  abrir,
  mesmoTexto,
  novoFluxo,
  planoValido,
  selar,
  validarIdToken,
  type FluxoGoogle,
  type IdentidadeGoogle,
} from './google.rules.js';

// Login com Google: GET /auth/google → Google → GET /auth/google/callback → frontend.
// Quem é novo completa o cadastro em POST /auth/google/completar.

const COOKIE_FLUXO = 'g_fluxo';
const COOKIE_CADASTRO = 'g_cadastro';

const opcoesCookie = (maxAge: number): CookieOptions => {
  const producao = process.env.NODE_ENV === 'production';
  const dominio = process.env.AUTH_COOKIE_DOMAIN || undefined;
  return {
    httpOnly: true,
    secure: producao,
    // A volta do Google é uma navegação de outro site: "lax" já manda o cookie nela.
    sameSite: producao ? 'none' : 'lax',
    path: '/api/v1/auth/google',
    maxAge,
    ...(dominio ? { domain: dominio } : {}),
  };
};

const limparCookie = (res: Response, nome: string): void => {
  const { maxAge: _maxAge, ...opcoes } = opcoesCookie(0);
  res.clearCookie(nome, opcoes);
};

type Resultado = 'entrou' | 'completar' | 'erro';
const voltarAoSite = (res: Response, resultado: Resultado, motivo?: string): void => {
  const url = new URL('/auth/callback', emailService.getFrontendBaseUrl());
  url.searchParams.set('google', resultado);
  if (motivo) url.searchParams.set('motivo', motivo);
  res.redirect(302, url.toString());
};

/** GET /auth/google: manda para o Google com state, nonce e PKCE guardados num cookie assinado. */
export const iniciarGoogle = (req: Request, res: Response): void => {
  if (!clienteGoogle().id) {
    logger.error('Login com Google sem GOOGLE_CLIENT_ID configurado');
    return voltarAoSite(res, 'erro', 'indisponivel');
  }
  const fluxo = novoFluxo(planoValido(req.query['plano']));
  res.cookie(COOKIE_FLUXO, selar('fluxo', fluxo), opcoesCookie(VALIDADE_FLUXO_MS));
  res.redirect(302, googleLoginApi.urlConsentimento(fluxo));
};

/** GET /auth/google/callback: confere tudo, abre a sessão (ou guarda a identidade para o cadastro). */
export const callbackGoogle = async (req: Request, res: Response): Promise<void> => {
  const fluxo = abrir<FluxoGoogle>('fluxo', req.cookies?.[COOKIE_FLUXO]);
  limparCookie(res, COOKIE_FLUXO);

  if (req.query['error']) {
    return voltarAoSite(res, 'erro', req.query['error'] === 'access_denied' ? 'cancelado' : 'google');
  }
  const code = req.query['code'];
  if (!fluxo || typeof code !== 'string' || !mesmoTexto(req.query['state'], fluxo.state)) {
    logger.warn({ temFluxo: Boolean(fluxo) }, 'Login com Google: state ausente, vencido ou diferente');
    return voltarAoSite(res, 'erro', 'expirado');
  }

  let google: ReturnType<typeof validarIdToken> = null;
  try {
    const idToken = await googleLoginApi.trocarCodigo(code, fluxo.verificador);
    google = validarIdToken(idToken, { clientId: clienteGoogle().id, nonce: fluxo.nonce });
  } catch (error: unknown) {
    logger.error({ err: error }, 'Login com Google: falha ao trocar o código');
    return voltarAoSite(res, 'erro', 'google');
  }
  if (!google) {
    logger.warn('Login com Google: id_token recusado');
    return voltarAoSite(res, 'erro', 'google');
  }

  try {
    const resultado = await authService.entrarComGoogle(res, google);
    if (resultado.resultado === 'entrou') return voltarAoSite(res, 'entrou');

    const identidade: IdentidadeGoogle = { ...google, plano: fluxo.plano, exp: Date.now() + VALIDADE_CADASTRO_MS };
    res.cookie(COOKIE_CADASTRO, selar('cadastro', identidade), opcoesCookie(VALIDADE_CADASTRO_MS));
    return voltarAoSite(res, 'completar');
  } catch (error: unknown) {
    const codigo = error instanceof AppError ? error.code : null;
    if (codigo !== 'UNAUTHORIZED' && codigo !== 'GOOGLE_OUTRA_CONTA') {
      logger.error({ err: error }, 'Login com Google: falha ao abrir a sessão');
    }
    const motivo = codigo === 'GOOGLE_OUTRA_CONTA' ? 'outra_conta' : codigo === 'UNAUTHORIZED' ? 'bloqueada' : 'erro';
    return voltarAoSite(res, 'erro', motivo);
  }
};

const identidadeDoCookie = (req: Request): IdentidadeGoogle | null =>
  abrir<IdentidadeGoogle>('cadastro', req.cookies?.[COOKIE_CADASTRO]);

const SEM_IDENTIDADE = () =>
  new AppError('O tempo para completar o cadastro acabou. Entre com o Google de novo.', 401, 'GOOGLE_CADASTRO_EXPIRADO');

/** GET /auth/google/cadastro: e-mail, nome e plano para a tela de completar o cadastro. */
export const dadosCadastroGoogle = (req: Request, res: Response, next: NextFunction): void => {
  const identidade = identidadeDoCookie(req);
  if (!identidade) return next(SEM_IDENTIDADE());
  sendSuccess(res, { email: identidade.email, nome: identidade.nome, plano: identidade.plano });
};

/** POST /auth/google/completar: cria o negócio e a conta com os dados do formulário e abre a sessão. */
export const completarCadastroGoogle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const identidade = identidadeDoCookie(req);
    if (!identidade) throw SEM_IDENTIDADE();
    const sessao = await authService.completarCadastroGoogle(res, identidade, req.body);
    limparCookie(res, COOKIE_CADASTRO);
    sendSuccess(res, sessao);
  } catch (error) {
    next(error);
  }
};
