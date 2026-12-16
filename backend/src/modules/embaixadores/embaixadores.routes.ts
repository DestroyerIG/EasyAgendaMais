import express from 'express';
import type { Request } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { authMiddleware } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { ipDoCliente } from '../authProprio/limites.js';
import { ApelidoParamsSchema, CandidaturaSchema, FecharAvisoSchema } from './embaixadores.types.js';
import { apelido, aviso, candidatar, candidatarComoDono, fecharAviso, indicacao, minha, painel } from './embaixadores.controller.js';

// Programa de embaixadores: candidatura pública (landing) e pelo painel da dona.
const router = express.Router();
const dona = [authMiddleware, requireRole(['tenant_admin'])];

const limitar = (max: number, code: string) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => ipKeyGenerator(ipDoCliente(req)),
    message: { success: false, error: { code, message: 'Muitas tentativas. Tente novamente em alguns minutos.' } },
  });
const envioLimiter = limitar(5, 'RATE_LIMIT_EMBAIXADOR');
const apelidoLimiter = limitar(30, 'RATE_LIMIT_EMBAIXADOR_APELIDO');
const indicacaoLimiter = limitar(60, 'RATE_LIMIT_INDICACAO');

router.post('/candidaturas', envioLimiter, validate({ body: CandidaturaSchema }), candidatar);
router.get('/apelido/:apelido', apelidoLimiter, validate({ params: ApelidoParamsSchema }), apelido);
// Confere o código de indicação do ?ref e do cadastro (devolve só o primeiro nome).
router.get('/indicacao/:apelido', indicacaoLimiter, validate({ params: ApelidoParamsSchema }), indicacao);

router.get('/minha', ...dona, minha);
router.get('/painel', ...dona, painel);
// Aviso do programa na tela Hoje: o que a dona já fechou.
router.get('/aviso', ...dona, aviso);
router.post('/aviso/fechar', ...dona, validate({ body: FecharAvisoSchema }), fecharAviso);
router.post('/minha-candidatura', ...dona, envioLimiter, validate({ body: CandidaturaSchema }), candidatarComoDono);

export default router;
