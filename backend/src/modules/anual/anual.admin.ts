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
import { DIAS_REEMBOLSO, contratosADevolver, podeReembolsar, somaDosContratos } from './anual.rules.js';
import type { ContratoAnual } from './anual.types.js';

// Ações do SuperAdmin no plano anual. O estorno só é pedido ao Asaas: quem desfaz o ano é o aviso dele.

const Confirmacao = z.object({
  confirmation: z.literal('CONFIRM', { message: 'Envie confirmation=CONFIRM para confirmar esta ação' }),
  reason: z.string().trim().min(3, 'Informe o motivo da ação').max(255),
});
export const EstornoParamsSchema = z.object({ id: z.string().uuid('ID inválido'), contratoId: z.string().uuid('ID inválido') });
export const EstornarAnualSchema = Confirmacao.extend({ foraDoPrazo: z.boolean().default(false) });
export const ValorAnualSalaoSchema = Confirmacao.extend({
  valor: z.number().min(5).max(99999)
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use no máximo duas casas decimais'),
});

const DEVOLVIDA = new Set(['REFUNDED', 'REFUND_REQUESTED', 'REFUND_IN_PROGRESS']);

const temCobranca = (c: ContratoAnual): boolean => !!(c.providerInstallmentId ?? c.providerPaymentId);

const desfazerAqui = async (c: ContratoAnual): Promise<void> => {
  await anualRepository.estornar(c.id);
  estadoContaService.invalidar(c.businessId);
};

/** Pode ser pedido de novo depois de uma falha no meio: o que o Asaas já está devolvendo fica como está. */
const pedirAoAsaas = async (c: ContratoAnual): Promise<void> => {
  const situacao = c.providerInstallmentId
    ? await asaasService.statusDasParcelas(c.providerInstallmentId)
    : [String((await asaasService.getPayment(c.providerPaymentId!))?.status ?? '').toUpperCase()];
  // Já devolvido, mas o contrato segue pago: o aviso do Asaas se perdeu.
  if (situacao.length > 0 && situacao.every((s) => s === 'REFUNDED')) return desfazerAqui(c);
  if (situacao.length > 0 && situacao.every((s) => DEVOLVIDA.has(s))) return;
  if (c.providerInstallmentId) await asaasService.estornarParcelamento(c.providerInstallmentId);
  else await asaasService.estornarCobranca(c.providerPaymentId!);
};

/** Com um pedido já aceito, a mensagem precisa dizer o que saiu e o que falta. */
const erroDoEstorno = (error: unknown, pedidos: ContratoAnual[]): unknown => {
  if (pedidos.length === 0) return error;
  const e = error as { message?: string; statusCode?: number };
  return new AppError(
    `A devolução da mudança de plano já foi pedida, mas a do ano não: ${e.message ?? 'erro no Asaas'} Tente de novo para completar.`,
    e.statusCode ?? 502,
    'ESTORNO_INCOMPLETO',
  );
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
    const lista = contratosADevolver(c, await anualRepository.listarDoNegocio(tenantId));
    if (!lista) throw new AppError('Há um pagamento anual mais recente. Estorne primeiro o mais novo.', 409, 'ESTORNE_O_MAIS_RECENTE');
    if (!foraDoPrazo && !podeReembolsar(c.pagoEm, new Date())) {
      throw new AppError(`O pagamento tem mais de ${DIAS_REEMBOLSO} dias. Confirme o estorno fora do prazo.`, 409, 'FORA_DO_PRAZO');
    }
    const resumo = { contratos: lista.map((x) => x.id), valor: somaDosContratos(lista) };
    const base = auditoria(req, tenantId, 'ANUAL_REFUND_REQUESTED');
    const pedidos: ContratoAnual[] = [];
    const comCobranca = lista.filter(temCobranca);
    try {
      for (const x of comCobranca) {
        await pedirAoAsaas(x);
        pedidos.push(x);
      }
      // Upgrade que saiu sem cobrança não terá aviso do Asaas. Só cai depois que a devolução do ano foi aceita.
      for (const x of lista.filter((y) => !temCobranca(y))) await desfazerAqui(x);
    } catch (error) {
      logger.error({ err: error, tenantId, contratoId }, 'Falha ao pedir o estorno do plano anual');
      await auditLogService.safeLogFailure({
        ...base,
        details: { ...resumo, reason, pedidos: pedidos.map((x) => x.id), valorPedido: somaDosContratos(pedidos), falhou: comCobranca[pedidos.length]?.id ?? null },
        errorMessage: (error as Error).message,
      });
      throw erroDoEstorno(error, pedidos);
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
