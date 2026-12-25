import express from 'express';
import { authMiddleware } from '../../middleware/auth.js';
import { requireRole, requireTenantRoles } from '../../middleware/rbac.js';
import { requireFeature } from '../../middleware/subscriptionGuard.js';
import { validate } from '../../middleware/validate.js';
import { LoteSchema, NovaImportacaoSchema, PreviaSchema } from './importacao.types.js';
import { criar, gravarLote, previa } from './importacao.controller.js';

const router = express.Router();
// Importação em massa é decisão da dona do salão.
const dona = [authMiddleware, requireTenantRoles, requireRole(['tenant_admin']), requireFeature('clients')];

router.post('/previa', ...dona, validate({ body: PreviaSchema }), previa);
router.post('/', ...dona, validate({ body: NovaImportacaoSchema }), criar);
router.post('/:id/lote', ...dona, validate({ body: LoteSchema }), gravarLote);

export default router;
