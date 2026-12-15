import express from 'express';
import { validate } from '../../middleware/validate.js';
import { AcaoBodySchema, AcaoParamsSchema, IdParamsSchema, ListaAdminQuerySchema } from './embaixadores.types.js';
import { decidir, indicados, listar } from './embaixadores.admin.controller.js';

// Montado em /admin/embaixadores com authMiddleware + requireAdmin (ver server.ts).
const router = express.Router();

router.get('/', validate({ query: ListaAdminQuerySchema }), listar);
router.get('/:id/indicados', validate({ params: IdParamsSchema }), indicados);
router.post('/:id/:acao', validate({ params: AcaoParamsSchema, body: AcaoBodySchema }), decidir);

export default router;
