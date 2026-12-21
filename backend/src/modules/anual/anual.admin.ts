import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { valorAnualCombinadoDe } from '../../config/valorPlano.js';
import { asaasService } from '../../integrations/asaas/service.js';
import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import { auditLogService } from '../../services/auditLogService.js';
import { AppError, NotFoundError } from '../../utils/errors.js';
import logger from '../../utils/logger.js';
import { sendSuccess } from '../../utils/response.js';
import { estadoContaService } from '../conta/estadoConta.service.js';
import { anualRepository } from './anual.repository.js';
import { DIAS_REEMBOLSO, podeReembolsar } from './anual.rules.js';
import type { ContratoAnual } from './anual.types.js';

// Ações do SuperAdmin no plano anual. O estorno só é pedido ao Asaas: quem desfaz o ano é o aviso dele.

const Confirmacao = z.object({
  confirmation: z.literal('CONFIRM', { message: 'Envie confirmation=CONFIRM para confirmar esta ação' }),
  reason: z.string().trim().min(3, 'Informe o motivo da ação').max(255),
});
export const EstornoParamsSchema = z.object({ id: z.string().uuid('ID inválido'), contratoId: z.string().uuid('ID inválido') });
export const EstornarAnualSchema = Confirmacao.extend({ foraDoPrazo: z.boolean().default(false) });
export const ValorAnualSalaoSchema = Confirmacao.extend({
  valor: z.number().min(5).max(999999)
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use no máximo duas casas decimais'),
});

const DEVOLVIDA = new Set(['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS']);
const upgrade = (c: ContratoAnual): boolean => c.finalidade === 'upgrade';
const pagoEm = (c: ContratoAnual): number => c.pagoEm?.getTime() ?? 0;

/** O que devolver, do mais novo para o mais antigo: o ano leva junto os upgrades pagos nele. */
const aDevolver = async (c: ContratoAnual): Promise<ContratoAnual[]> => {
  const pagos = (await anualRepository.pagosDoNegocio(c.businessId)).filter((p) => p.id !== c.id);
  if (pagos.some((p) => pagoEm(p) > pagoEm(c) && (upgrade(c) || !upgrade(p)))) {
    throw new AppError('Há um pagamento anual mais recente. Estorne primeiro o mais novo.', 409, 'ESTORNE_O_MAIS_RECENTE');
  }
  if (upgrade(c)) return [c];
  const doAno = pagos.filter((p) => upgrade(p) && p.fim?.getTime() === c.fim?.getTime());
  return [...doAno.sort((a, b) => pagoEm(b) - pagoEm(a)), c];
};

/** Pode ser pedido de novo depois de uma falha no meio: o que o Asaas já devolveu fica como está. */
const pedirAoAsaas = async (c: ContratoAnual): Promise<void> => {
  if (c.providerInstallmentId) {
    const parcelas = await asaasService.statusDasParcelas(c.providerInstallmentId);
    if (parcelas.length > 0 && parcelas.every((s) => DEVOLVIDA.has(s))) return;
    await asaasService.estornarParcelamento(c.providerInstallmentId);
  } else if (c.providerPaymentId) {
    const cobranca = await asaasService.getPayment(c.providerPaymentId);
    if (DEVOLVIDA.has(String(cobranca?.status ?? '').toUpperCase())) return;
    await asaasService.estornarCobranca(c.providerPaymentId);
  } else {
    // Diferença de upgrade que saiu sem cobrança: não haverá aviso do Asaas.
    await anualRepository.estornar(c.id);
    estadoContaService.invalidar(c.businessId);
  }
};

const auditoria = (req: Request, tenantId: string, actionType: string) => ({
  req,
  actionType,
  actorUserId: req.user?.userId ?? null,
  actorBusinessId: req.user?.businessId ?? null,
  targetBusinessId: tenantId,
  resourceType: 'subscription',
  resourceId: tenantId,
});

export const estornarAnual = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id: tenantId, contratoId } = req.params as z.infer<typeof EstornoParamsSchema>;
    const { reason, foraDoPrazo } = req.body as z.infer<typeof EstornarAnualSchema>;
    const c = await anualRepository.doNegocio(tenantId, contratoId);
    if (!c) throw new NotFoundError('Contrato');
    if (c.status !== 'pago' || !c.pagoEm) {
      throw new AppError('Só dá para estornar um contrato pago.', 409, 'CONTRATO_NAO_PAGO');
    }
    const lista = await aDevolver(c);
    if (!foraDoPrazo && !podeReembolsar(c.pagoEm, new Date())) {
      throw new AppError(`O pagamento tem mais de ${DIAS_REEMBOLSO} dias. Confirme o estorno fora do prazo.`, 409, 'FORA_DO_PRAZO');
    }
    const resumo = {
      contratos: lista.map((x) => x.id),
      valor: Number(lista.reduce((s, x) => s + x.valorTotal, 0).toFixed(2)),
    };
    const base = auditoria(req, tenantId, 'ANUAL_REFUND_REQUESTED');
    try {
      for (const x of lista) await pedirAoAsaas(x);
    } catch (error) {
      logger.error({ err: error, tenantId, contratoId }, 'Falha ao pedir o estorno do plano anual');
      await auditLogService.safeLogFailure({ ...base, details: { ...resumo, reason }, errorMessage: (error as Error).message });
      throw error;
    }
    await auditLogService.logAdminAction({ ...base, details: { ...resumo, reason, foraDoPrazo } });
    logger.info({ tenantId, ...resumo }, 'Admin: estorno do plano anual pedido');
    sendSuccess(res, resumo);
  } catch (error) {
    next(error);
  }
};

/** Salão sob consulta: valor do ano combinado com o negócio. */
export const definirValorAnualSalao = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const tenantId = req.params['id'] as string;
    const { valor, reason } = req.body as z.infer<typeof ValorAnualSalaoSchema>;
    const context = await subscriptionRepository.getBusinessBillingContext(tenantId);
    if (!context) throw new NotFoundError('Negócio');
    await subscriptionRepository.mesclarMetadataCobranca(tenantId, { valorAnualCombinado: valor });
    await auditLogService.logAdminAction({
      ...auditoria(req, tenantId, 'SALAO_ANNUAL_VALUE_SET'),
      details: { valor, valorAnterior: valorAnualCombinadoDe(context.metadata), reason },
    });
    sendSuccess(res, { tenantId, valorAnualSalao: valor });
  } catch (error) {
    next(error);
  }
};
