import type { Request } from 'express';
import { isIP } from 'node:net';
import rateLimit, { ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { mesmoTexto } from './google.rules.js';

// Limites de tentativa do login próprio. Por IP (quem tenta muitas contas) e por e-mail
// (quem tenta muitas senhas numa conta, ou enche a caixa de alguém com e-mails).

const MINUTO = 60 * 1000;

/**
 * IP de quem fez o pedido. As telas chamam a API pelo BFF do Next, então a conexão vem sempre do
 * servidor do site: o BFF manda o IP da pessoa em x-cliente-ip, com o segredo compartilhado
 * (BFF_SHARED_SECRET) em x-bff-segredo. Sem o segredo certo, vale o IP da conexão.
 */
export const ipDoCliente = (req: Request): string => {
  const segredo = process.env.BFF_SHARED_SECRET;
  const informado = String(req.get('x-cliente-ip') ?? '').trim();
  if (segredo && segredo.length >= 32 && mesmoTexto(req.get('x-bff-segredo'), segredo) && isIP(informado)) {
    return informado;
  }
  return req.ip ?? 'unknown';
};

const porIp = (req: Request): string => ipKeyGenerator(ipDoCliente(req));

const porEmail = (prefixo: string) => (req: Request): string => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  // Sem e-mail no corpo, cai no IP: a validação recusa o pedido logo depois.
  return email ? `${prefixo}:${email}` : `${prefixo}:ip:${porIp(req)}`;
};

const criar = (windowMs: number, max: number, keyGenerator: (req: Request) => string): RateLimitRequestHandler =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    message: {
      success: false,
      error: { code: 'RATE_LIMIT_AUTH', message: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
    },
  });

/** Login: 30 por IP e 10 por e-mail a cada 15 minutos. */
export const limitesLogin = [criar(15 * MINUTO, 30, porIp), criar(15 * MINUTO, 10, porEmail('login'))];

/** Pedidos que mandam e-mail (esqueci a senha, reenviar confirmação): 10 por IP em 15 min, 3 por e-mail por hora. */
export const limitesEnvioEmail = [criar(15 * MINUTO, 10, porIp), criar(60 * MINUTO, 3, porEmail('envio'))];

/** Uso de código (confirmar e-mail, redefinir senha): 20 por IP em 15 minutos. */
export const limitesCodigo = [criar(15 * MINUTO, 20, porIp)];

/** Ida e volta do login com Google: 30 por IP a cada 15 minutos. */
export const limitesGoogle = [criar(15 * MINUTO, 30, porIp)];

/** Cadastro: 10 por IP por hora. */
export const limitesCadastro = [criar(60 * MINUTO, 10, porIp)];
