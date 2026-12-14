import type { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { embaixadoresService as service } from './embaixadores.service.js';
import type { Aba, AcaoAdmin } from './embaixadores.types.js';

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const admin = (req: Request) => ({ userId: req.user.userId, businessId: req.user.businessId ?? null });

export const listar: H = async (req, res, next) => {
  try { sendSuccess(res, await service.listar(req.query.aba as Aba)); } catch (e) { next(e); }
};
export const decidir: H = async (req, res, next) => {
  try {
    await service.decidir(req.params.id as string, req.params.acao as AcaoAdmin, admin(req), req.body?.motivo, req);
    sendSuccess(res, { ok: true });
  } catch (e) { next(e); }
};
