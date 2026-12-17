/**
 * Marca no banco e nos caches que a instância do negócio não está mais conectada.
 *
 * A Evolution 2.4 não manda CONNECTION_UPDATE "close" quando a sessão termina por um logout ou uma
 * exclusão pedidos pela API: o sistema registra a desconexão ele mesmo, logo depois de pedi-la.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import logger from '../../utils/logger.js';
import { invalidateTenant } from './tenant/tenantCache.js';
import { updateInstanceDirect } from './whatsappInstanceCache.js';

/** Nunca lança: a desconexão já aconteceu, e a rotina de cada minuto corrige o que faltar. */
export const registrarDesconexao = async (instanceName: string | null | undefined, status = 'close'): Promise<void> => {
  const nome = instanceName?.trim().toLowerCase();
  if (!nome) return;
  invalidateTenant(instanceName as string);
  updateInstanceDirect(instanceName, { status });
  try {
    await prisma.$executeRaw(Prisma.sql`
      UPDATE businesses SET whatsapp_connected_at = NULL
       WHERE lower(btrim(whatsapp_instance_name)) = ${nome}
         AND whatsapp_connected_at IS NOT NULL
    `);
  } catch (err) {
    logger.warn({ err, instanceName }, 'Desconexão: não consegui limpar whatsapp_connected_at');
  }
};
