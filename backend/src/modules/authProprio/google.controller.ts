import type { NextFunction, Request, Response } from 'express';
import { authService } from '../../services/authService.js';
import { sendSuccess } from '../../utils/response.js';
import { AppError } from '../../utils/errors.js';
import logger from '../../utils/logger.js';
import { clienteGoogle, googleLoginApi } from './google.api.js';
import {
  VALIDADE_CADASTRO_MS,
  abrir,
  mesmoTexto,
  novoFluxo,
  planoValido,
  selar,
  validarIdToken,
  type FluxoGoogle,
  type IdentidadeGoogle,
} from './google.rules.js';

// Login com Google. O backend só fala JSON e não guarda estado: o "fluxo" (state, nonce, PKCE) e a
// "identidade" de quem ainda vai se cadastrar saem selados (HMAC). O BFF do Next guarda os selos em
// cookies httpOnly no domínio do site e faz os redirecionamentos.
//
// POST /auth/google/inicio     { plano? }                     → { url, fluxo }
// POST /auth/google/callback   { fluxo, state, code, error? } → sessão, ou { resultado: 'completar', cadastro, ... }
// POST /auth/google/cadastro   { cadastro }                   → { email, nome, plano }
// POST /auth/google/completar  { cadastro, ...dados }         → sessão

const erro = (codigo: string, mensagem: string, status = 400) => new AppError(mensagem, status, codigo);

export const inicioGoogle = (req: Request, res: Response, next: NextFunction): void => {
  if (!clienteGoogle().id) {
    logger.error('Login com Google sem GOOGLE_CLIENT_ID configurado');
    return next(erro('GOOGLE_INDISPONIVEL', 'Login com Google indisponível no momento.', 503));
  }
  const fluxo = novoFluxo(planoValido(req.body?.plano));
  sendSuccess(res, { url: googleLoginApi.urlConsentimento(fluxo), fluxo: selar('fluxo', fluxo) });
};

export const callbackGoogle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { fluxo: selado, state, code, error } = req.body ?? {};
    if (error) {
      throw error === 'access_denied'
        ? erro('GOOGLE_CANCELADO', 'O login com Google foi cancelado.')
        : erro('GOOGLE_RECUSADO', 'O Google não autorizou o login.');
    }
    const fluxo = abrir<FluxoGoogle>('fluxo', selado);
    if (!fluxo || typeof code !== 'string' || !code || !mesmoTexto(state, fluxo.state)) {
      logger.warn({ temFluxo: Boolean(fluxo) }, 'Login com Google: state ausente, vencido ou diferente');
      throw erro('GOOGLE_EXPIRADO', 'O login com Google expirou. Tente de novo.');
    }

    let google: ReturnType<typeof validarIdToken> = null;
    try {
      const idToken = await googleLoginApi.trocarCodigo(code, fluxo.verificador);
      google = validarIdToken(idToken, { clientId: clienteGoogle().id, nonce: fluxo.nonce });
    } catch (falha: unknown) {
      logger.error({ err: falha }, 'Login com Google: falha ao trocar o código');
      throw erro('GOOGLE_RECUSADO', 'Não foi possível confirmar o login com o Google.');
    }
    if (!google) {
      logger.warn('Login com Google: id_token recusado');
      throw erro('GOOGLE_RECUSADO', 'Não foi possível confirmar o login com o Google.');
    }

    const resultado = await authService.entrarComGoogle(res, google);
    if (resultado.resultado === 'entrou') {
      sendSuccess(res, { ...resultado.sessao, resultado: 'entrou' });
      return;
    }
    const identidade: IdentidadeGoogle = { ...google, plano: fluxo.plano, exp: Date.now() + VALIDADE_CADASTRO_MS };
    sendSuccess(res, {
      resultado: 'completar',
      cadastro: selar('cadastro', identidade),
      email: identidade.email,
      nome: identidade.nome,
      plano: identidade.plano,
    });
  } catch (falha) {
    next(falha);
  }
};

const identidadeDe = (selado: unknown): IdentidadeGoogle => {
  const identidade = abrir<IdentidadeGoogle>('cadastro', selado);
  if (!identidade) {
    throw erro('GOOGLE_CADASTRO_EXPIRADO', 'O tempo para completar o cadastro acabou. Entre com o Google de novo.', 401);
  }
  return identidade;
};

export const dadosCadastroGoogle = (req: Request, res: Response, next: NextFunction): void => {
  try {
    const identidade = identidadeDe(req.body?.cadastro);
    sendSuccess(res, { email: identidade.email, nome: identidade.nome, plano: identidade.plano });
  } catch (falha) {
    next(falha);
  }
};

export const completarCadastroGoogle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { cadastro, ...dados } = req.body ?? {};
    const identidade = identidadeDe(cadastro);
    sendSuccess(res, await authService.completarCadastroGoogle(res, identidade, dados));
  } catch (falha) {
    next(falha);
  }
};
