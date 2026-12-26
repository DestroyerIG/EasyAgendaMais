import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { NotFoundError } from '../../utils/errors.js';
import { sendSuccess, sendCreated } from '../../utils/response.js';
import { importacaoService } from './importacao.service.js';

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;

// id que não é UUID responde 404 (o Prisma devolveria 500 numa coluna uuid).
const id = (req: Request): string => {
  const r = z.string().uuid().safeParse(req.params['id']);
  if (!r.success) throw new NotFoundError('Importação');
  return r.data;
};

export const previa: H = async (req, res, next) => {
  try { sendSuccess(res, await importacaoService.previa(req.user.businessId!, req.body.linhas)); } catch (e) { next(e); }
};
export const criar: H = async (req, res, next) => {
  try { sendCreated(res, await importacaoService.criar(req.user.businessId!, req.user.userId, req.body)); } catch (e) { next(e); }
};
export const gravarLote: H = async (req, res, next) => {
  try { sendSuccess(res, await importacaoService.gravarLote(req.user.businessId!, id(req), req.body)); } catch (e) { next(e); }
};
export const ultima: H = async (req, res, next) => {
  try { sendSuccess(res, await importacaoService.ultima(req.user.businessId!)); } catch (e) { next(e); }
};
export const desfazer: H = async (req, res, next) => {
  try { sendSuccess(res, await importacaoService.desfazer(req.user.businessId!, id(req))); } catch (e) { next(e); }
};
