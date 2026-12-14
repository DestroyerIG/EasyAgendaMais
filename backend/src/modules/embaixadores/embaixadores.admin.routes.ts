import express from 'express';
import { validate } from '../../middleware/validate.js';
import { AcaoBodySchema, AcaoParamsSchema, ListaAdminQuerySchema } from './embaixadores.types.js';
import { decidir, listar } from './embaixadores.admin.controller.js';

// Montado em /admin/embaixadores com authMiddleware + requireAdmin (ver server.ts).
const router = express.Router();

router.get('/', validate({ query: ListaAdminQuerySchema }), listar);
router.post('/:id/:acao', validate({ params: AcaoParamsSchema, body: AcaoBodySchema }), decidir);

export default router;
