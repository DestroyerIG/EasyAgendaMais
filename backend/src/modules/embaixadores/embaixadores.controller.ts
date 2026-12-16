import type { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { indicacoesService } from '../indicacoes/indicacoes.service.js';
import { embaixadoresService as service } from './embaixadores.service.js';

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;

export const candidatar: H = async (req, res, next) => {
  try { sendSuccess(res, await service.candidatar(req.body, null), 201); } catch (e) { next(e); }
};
export const candidatarComoDono: H = async (req, res, next) => {
  try { sendSuccess(res, await service.candidatar(req.body, req.user.businessId ?? null), 201); } catch (e) { next(e); }
};
export const apelido: H = async (req, res, next) => {
  try { sendSuccess(res, await service.apelidoDisponivel(req.params.apelido as string)); } catch (e) { next(e); }
};
export const indicacao: H = async (req, res, next) => {
  try { sendSuccess(res, await indicacoesService.conferir(req.params.apelido as string)); } catch (e) { next(e); }
};
export const minha: H = async (req, res, next) => {
  try {
    const businessId = req.user.businessId;
    sendSuccess(res, businessId ? await service.minha(businessId, req.user.email ?? '') : null);
  } catch (e) { next(e); }
};
export const painel: H = async (req, res, next) => {
  try {
    const businessId = req.user.businessId;
    sendSuccess(res, businessId ? await service.painel(businessId, req.user.email ?? '') : null);
  } catch (e) { next(e); }
};
export const aviso: H = async (req, res, next) => {
  try {
    const businessId = req.user.businessId;
    sendSuccess(res, businessId ? await service.aviso(businessId) : { fechado: null });
  } catch (e) { next(e); }
};
export const fecharAviso: H = async (req, res, next) => {
  try {
    const businessId = req.user.businessId;
    if (businessId) await service.fecharAviso(businessId, req.body.situacao);
    sendSuccess(res, null);
  } catch (e) { next(e); }
};
