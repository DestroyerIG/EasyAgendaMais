import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { normalizePhone } from '../../utils/whatsapp.js';
import type { ClienteExistente } from './importacao.types.js';

type Db = Prisma.TransactionClient | typeof prisma;

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

export const importacaoRepository = {
  /**
   * Clientes do salão pelo telefone normalizado (o cadastro antigo pode ter máscara).
   * Quando duas têm o mesmo telefone normalizado, fica a mais antiga.
   */
  async clientesPorTelefone(businessId: string, db: Db = prisma): Promise<Map<string, ClienteExistente>> {
    const rows = await db.client.findMany({
      where: { businessId },
      select: { id: true, phone: true, email: true, birthDate: true, address: true, notes: true, importacaoId: true },
      orderBy: { createdAt: 'asc' },
    });
    const mapa = new Map<string, ClienteExistente>();
    for (const r of rows) {
      const chave = normalizePhone(r.phone);
      if (!chave || mapa.has(chave)) continue;
      mapa.set(chave, {
        id: r.id, email: r.email, birthDate: ymd(r.birthDate), address: r.address, notes: r.notes, importacaoId: r.importacaoId,
      });
    }
    return mapa;
  },
};
