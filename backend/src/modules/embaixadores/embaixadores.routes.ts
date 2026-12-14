import express from 'express';
import type { Request } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { authMiddleware } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { ipDoCliente } from '../authProprio/limites.js';
import { ApelidoParamsSchema, CandidaturaSchema } from './embaixadores.types.js';
import { apelido, candidatar, candidatarComoDono, minha } from './embaixadores.controller.js';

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

router.post('/candidaturas', envioLimiter, validate({ body: CandidaturaSchema }), candidatar);
router.get('/apelido/:apelido', apelidoLimiter, validate({ params: ApelidoParamsSchema }), apelido);

router.get('/minha', ...dona, minha);
router.post('/minha-candidatura', ...dona, envioLimiter, validate({ body: CandidaturaSchema }), candidatarComoDono);

export default router;
