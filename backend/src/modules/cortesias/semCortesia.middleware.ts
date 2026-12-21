import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../../utils/errors.js';
import { estadoContaService } from '../conta/estadoConta.service.js';
import { mensagemEmCortesia } from './cortesias.rules.js';

/**
 * Durante a cortesia o dono não assina, não cancela nem troca de plano: quem cuida é o SuperAdmin.
 * Responde 409 EM_CORTESIA com a data de fim.
 */
export async function semCortesia(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const businessId = (req as Request & { user?: { businessId?: string | null } }).user?.businessId;
    if (!businessId) return next();
    const estado = await estadoContaService.doNegocio(businessId);
    if (estado.tipo === 'ativa' && estado.cortesia) {
      return next(new AppError(mensagemEmCortesia(estado.cortesia.fim, estado.cortesia.gratuidade), 409, 'EM_CORTESIA'));
    }
    next();
  } catch (e) {
    next(e);
  }
}
