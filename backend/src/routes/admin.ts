import express from 'express';
// @ts-ignore
import { authMiddleware } from '../middleware/auth.js';
// @ts-ignore
import { requireAdmin } from '../middleware/rbac.js';
import { ConcederSchema, EncerrarSchema, RenovarSchema } from '../modules/cortesias/cortesias.types.js';
import { concederCortesia, encerrarCortesia, renovarCortesia } from '../modules/cortesias/cortesias.admin.controller.js';
import { EstornarAnualSchema, EstornoParamsSchema, ValorAnualSalaoSchema, definirValorAnualSalao, estornarAnual } from '../modules/anual/anual.admin.js';
// @ts-ignore
import { validate } from '../middleware/validate.js';
// @ts-ignore
import {
  getAdminMetrics,
  getAdminTenants,
  exportAdminTenants,
  getAdminTenantDetails,
  getAdminTenantProfessionals,
  setAdminProfessionalAvailability,
  adminProfessionalParamsSchema,
  adminProfessionalAvailabilityBodySchema,
  getAdminTenantAudit,
  exportAdminTenantAudit,
  blockTenant,
  unblockTenant,
  softDeleteTenant,
  excluirDefinitivo,
  blockUser,
  unblockUser,
  getAdminSubscriptions,
  resyncSubscription,
  overridePlan,
  definirValorSalao,
  overrideStatus,
  estenderTeste,
  cancelSubscriptionAdmin,
  getAdminAuditLogs,
  adminMetricsQuerySchema,
  adminTenantListQuerySchema,
  adminTenantFiltrosSchema,
  adminTenantAuditQuerySchema,
  adminSubscriptionListQuerySchema,
  adminAuditLogQuerySchema,
  adminActionParamsSchema,
  adminActionBodySchema,
} from '../controllers/adminController.js';
// @ts-ignore
import {
  adminOverridePlanBodySchema,
  adminValorSalaoBodySchema,
  adminOverrideStatusBodySchema,
  adminCancelSubscriptionBodySchema,
  adminExtendTrialBodySchema,
  adminHardDeleteBodySchema,
} from '../validators/schemas/index.js';
// @ts-ignore
import {
  listCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
} from '../controllers/couponController.js';

const router = express.Router();

router.use(authMiddleware, requireAdmin);

router.get('/metrics', validate({ query: adminMetricsQuerySchema }), getAdminMetrics);

router.get('/tenants', validate({ query: adminTenantListQuerySchema }), getAdminTenants);
// Antes de /tenants/:id, senão "export.csv" seria lido como id.
router.get('/tenants/export.csv', validate({ query: adminTenantFiltrosSchema }), exportAdminTenants);
router.get('/tenants/:id', validate({ params: adminActionParamsSchema }), getAdminTenantDetails);
router.get('/tenants/:id/profissionais', validate({ params: adminActionParamsSchema }), getAdminTenantProfessionals);
router.patch('/tenants/:id/profissionais/:professionalId/disponibilidade', validate({ params: adminProfessionalParamsSchema, body: adminProfessionalAvailabilityBodySchema }), setAdminProfessionalAvailability);
router.get('/tenants/:id/auditoria', validate({ params: adminActionParamsSchema, query: adminTenantAuditQuerySchema }), getAdminTenantAudit);
router.get('/tenants/:id/auditoria.csv', validate({ params: adminActionParamsSchema, query: adminTenantAuditQuerySchema }), exportAdminTenantAudit);
router.patch('/tenants/:id/block', validate({ params: adminActionParamsSchema, body: adminActionBodySchema }), blockTenant);
router.patch('/tenants/:id/unblock', validate({ params: adminActionParamsSchema, body: adminActionBodySchema }), unblockTenant);
router.post('/tenants/:id/cortesia', validate({ params: adminActionParamsSchema, body: ConcederSchema }), concederCortesia);
router.post('/tenants/:id/cortesia/renovar', validate({ params: adminActionParamsSchema, body: RenovarSchema }), renovarCortesia);
router.post('/tenants/:id/cortesia/encerrar', validate({ params: adminActionParamsSchema, body: EncerrarSchema }), encerrarCortesia);
router.patch('/tenants/:id/trial', validate({ params: adminActionParamsSchema, body: adminExtendTrialBodySchema }), estenderTeste);
router.delete('/tenants/:id', validate({ params: adminActionParamsSchema, body: adminActionBodySchema }), softDeleteTenant);
router.delete('/tenants/:id/definitivo', validate({ params: adminActionParamsSchema, body: adminHardDeleteBodySchema }), excluirDefinitivo);

router.patch('/users/:id/block', validate({ params: adminActionParamsSchema, body: adminActionBodySchema }), blockUser);
router.patch('/users/:id/unblock', validate({ params: adminActionParamsSchema, body: adminActionBodySchema }), unblockUser);

router.get('/subscriptions', validate({ query: adminSubscriptionListQuerySchema }), getAdminSubscriptions);
router.post('/subscriptions/:id/resync', validate({ params: adminActionParamsSchema, body: adminActionBodySchema }), resyncSubscription);
router.patch('/subscriptions/:id/plan', validate({ params: adminActionParamsSchema, body: adminOverridePlanBodySchema }), overridePlan);
router.patch('/subscriptions/:id/valor-salao', validate({ params: adminActionParamsSchema, body: adminValorSalaoBodySchema }), definirValorSalao);
router.patch('/subscriptions/:id/valor-anual-salao', validate({ params: adminActionParamsSchema, body: ValorAnualSalaoSchema }), definirValorAnualSalao);
router.post('/subscriptions/:id/anual/:contratoId/estornar', validate({ params: EstornoParamsSchema, body: EstornarAnualSchema }), estornarAnual);
router.patch('/subscriptions/:id/status', validate({ params: adminActionParamsSchema, body: adminOverrideStatusBodySchema }), overrideStatus);
router.post('/subscriptions/:id/cancel', validate({ params: adminActionParamsSchema, body: adminCancelSubscriptionBodySchema }), cancelSubscriptionAdmin);

router.get('/logs', validate({ query: adminAuditLogQuerySchema }), getAdminAuditLogs);

router.get('/coupons', listCoupons);
router.post('/coupons', createCoupon);
router.patch('/coupons/:id', updateCoupon);
router.delete('/coupons/:id', deleteCoupon);

export default router;
