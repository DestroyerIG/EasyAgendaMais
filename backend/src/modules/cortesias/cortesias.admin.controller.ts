import type { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { cortesiasService } from './cortesias.service.js';
import type { ConcederInput, EncerrarInput, RenovarInput } from './cortesias.types.js';

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;
const id = (req: Request) => req.params['id'] as string;

export const concederCortesia: H = async (req, res, next) => {
  try {
    const b = req.body as ConcederInput;
    const data = await cortesiasService.conceder(id(req), { plano: b.plano, prazoMeses: b.prazoMeses, reason: b.reason }, req.user, req);
    sendSuccess(res, data, 201);
  } catch (e) { next(e); }
};

export const renovarCortesia: H = async (req, res, next) => {
  try {
    const b = req.body as RenovarInput;
    sendSuccess(res, await cortesiasService.renovar(id(req), { prazoMeses: b.prazoMeses, reason: b.reason }, req.user, req));
  } catch (e) { next(e); }
};

export const encerrarCortesia: H = async (req, res, next) => {
  try {
    const b = req.body as EncerrarInput;
    await cortesiasService.encerrar(id(req), { reason: b.reason }, req.user, req);
    sendSuccess(res, { tenantId: id(req) });
  } catch (e) { next(e); }
};
