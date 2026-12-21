import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { anualService } from './anual.service.js';

type Acao = (req: Request, businessId: string) => Promise<unknown>;

const responder = (acao: Acao) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    sendSuccess(res, await acao(req, req.user.businessId!));
  } catch (error) {
    next(error);
  }
};

export const previaAnual = responder((req, id) => anualService.previa(id, req.body));
export const comprarAnual = responder((req, id) => anualService.comprar(id, req.body));
export const situacaoAnual = responder((req, id) => anualService.situacao(id, String(req.params.contratoId)));
