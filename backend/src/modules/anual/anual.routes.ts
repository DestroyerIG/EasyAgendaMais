import express from 'express';
import { authMiddleware } from '../../middleware/auth.js';
import { requireRole, requireTenantRoles } from '../../middleware/rbac.js';
import { requireFeature } from '../../middleware/subscriptionGuard.js';
import { validate } from '../../middleware/validate.js';
import { semCortesia } from '../cortesias/semCortesia.middleware.js';
import { comprarAnual, previaAnual, situacaoAnual } from './anual.controller.js';
import { ContratoParamsSchema, PedidoAnualSchema } from './anual.types.js';

const router = express.Router();
// Comprar o anual é da dona da conta, não da equipe.
const acao = [authMiddleware, requireRole(['tenant_admin']), requireFeature('billing'), semCortesia];
const leitura = [authMiddleware, requireTenantRoles, requireFeature('subscription_status')];

router.post('/previa', ...acao, validate({ body: PedidoAnualSchema }), previaAnual);
router.post('/', ...acao, validate({ body: PedidoAnualSchema }), comprarAnual);
router.get('/:contratoId', ...leitura, validate({ params: ContratoParamsSchema }), situacaoAnual);

export default router;
