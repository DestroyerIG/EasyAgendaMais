import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { statusAoVencer } from './cortesias.rules.js';

// SQL cru, no molde de embaixadores. atualizado_em não tem gatilho: todo UPDATE grava.

export interface LinhaCortesia {
  id: string;
  business_id: string;
  embaixador_id: string | null;
  plano: string;
  inicio: Date;
  fim: Date | null;
  motivo: string;
  plano_anterior: string;
  status_assinatura_anterior: string;
  cobranca_adiada: boolean;
  assinatura_cancelada: boolean;
  situacao: string;
  concedida_em: Date;
  concedida_por: string | null;
  conquistada_em: Date | null;
  conquista_avisada_em: Date | null;
  tolerancia_desde: Date | null;
  embaixador_nome: string | null;
  embaixador_apelido: string | null;
}

export interface NovaCortesia {
  businessId: string;
  embaixadorId: string | null;
  plano: string;
  inicio: Date;
  fim: Date | null;
  motivo: string;
  planoAnterior: string;
  statusAssinaturaAnterior: string;
  cobrancaAdiada: boolean;
  assinaturaCancelada: boolean;
  concedidaPor: string | null;
  /** Prazo dado pelo admin, que a rotina da gratuidade não encurta. Null na concessão automática. */
  garantidaAte: Date | null;
  conquistadaEm: Date | null;
  conquistaAvisadaEm: Date | null;
}

type Tx = Prisma.TransactionClient;

const COLUNAS = Prisma.sql`
  c.id, c.business_id, c.embaixador_id, c.plano, c.inicio, c.fim, c.motivo, c.plano_anterior,
  c.status_assinatura_anterior, c.cobranca_adiada, c.assinatura_cancelada, c.situacao,
  c.concedida_em, c.concedida_por, c.conquistada_em, c.conquista_avisada_em, c.tolerancia_desde, e.nome AS embaixador_nome, e.apelido AS embaixador_apelido`;

async function porId(tx: Tx, id: string): Promise<LinhaCortesia> {
  const rows = await tx.$queryRaw<LinhaCortesia[]>(Prisma.sql`
    SELECT ${COLUNAS} FROM cortesias c LEFT JOIN embaixadores e ON e.id = c.embaixador_id WHERE c.id = ${id}::uuid
  `);
  return rows[0];
}

async function inserir(tx: Tx, n: NovaCortesia): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    INSERT INTO cortesias (business_id, embaixador_id, plano, inicio, fim, motivo, plano_anterior,
      status_assinatura_anterior, cobranca_adiada, assinatura_cancelada, concedida_por,
      garantida_ate, conquistada_em, conquista_avisada_em)
    VALUES (${n.businessId}::uuid, ${n.embaixadorId}::uuid, ${n.plano}, ${n.inicio}, ${n.fim}, ${n.motivo},
      ${n.planoAnterior}, ${n.statusAssinaturaAnterior}, ${n.cobrancaAdiada}, ${n.assinaturaCancelada},
      ${n.concedidaPor}::uuid, ${n.garantidaAte}, ${n.conquistadaEm}, ${n.conquistaAvisadaEm})
    RETURNING id
  `);
  return rows[0].id;
}

/** Plano da cortesia no negócio. Assinatura cancelada no Asaas sai do negócio (o dono assina de novo ao fim). */
async function aplicarNoNegocio(tx: Tx, id: string, n: NovaCortesia): Promise<void> {
  await tx.$executeRaw(Prisma.sql`
    UPDATE businesses
    SET plan = ${n.plano}, subscription_status = 'active', cortesia_id = ${id}::uuid,
        provider_subscription_id = CASE WHEN ${n.assinaturaCancelada} THEN NULL ELSE provider_subscription_id END,
        updated_at = now()
    WHERE id = ${n.businessId}::uuid
  `);
}

export const cortesiasRepository = {
  async ativaDoNegocio(businessId: string): Promise<LinhaCortesia | null> {
    const rows = await prisma.$queryRaw<LinhaCortesia[]>(Prisma.sql`
      SELECT ${COLUNAS} FROM cortesias c LEFT JOIN embaixadores e ON e.id = c.embaixador_id
      WHERE c.business_id = ${businessId}::uuid AND c.situacao = 'ativa'
    `);
    return rows[0] ?? null;
  },

  async embaixadorAprovado(businessId: string): Promise<string | null> {
    const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM embaixadores WHERE business_id = ${businessId}::uuid AND status = 'aprovado'
      ORDER BY criado_em DESC LIMIT 1
    `);
    return rows[0]?.id ?? null;
  },

  conceder(n: NovaCortesia): Promise<LinhaCortesia> {
    return prisma.$transaction(async (tx) => {
      const id = await inserir(tx, n);
      await aplicarNoNegocio(tx, id, n);
      return porId(tx, id);
    });
  },

  /** A ativa vira 'renovada' e a nova assume. Null se a ativa já não estava ativa (corrida com o vencimento). */
  renovar(anteriorId: string, n: NovaCortesia): Promise<LinhaCortesia | null> {
    return prisma.$transaction(async (tx) => {
      const mudou = await tx.$executeRaw(Prisma.sql`
        UPDATE cortesias SET situacao = 'renovada', atualizado_em = now()
        WHERE id = ${anteriorId}::uuid AND situacao = 'ativa'
      `);
      if (mudou === 0) return null;
      const id = await inserir(tx, n);
      await aplicarNoNegocio(tx, id, n);
      return porId(tx, id);
    });
  },

  /**
   * Fim da cortesia (vencida pela rotina ou encerrada pelo admin): devolve o plano e o status que a conta
   * teria sem ela (statusAoVencer). Idempotente: só age sobre a cortesia ainda ativa.
   */
  finalizar(id: string, situacao: 'vencida' | 'encerrada', por: string | null): Promise<LinhaCortesia | null> {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        UPDATE cortesias SET situacao = ${situacao}, encerrada_em = now(), encerrada_por = ${por}::uuid, atualizado_em = now()
        WHERE id = ${id}::uuid AND situacao = 'ativa'
        RETURNING id
      `);
      if (rows.length === 0) return null;
      const c = await porId(tx, id);
      const negocio = await tx.$queryRaw<{ cancelada: boolean; pago_ate: Date | null }[]>(Prisma.sql`
        SELECT (provider_subscription_id IS NULL OR COALESCE(subscription_cancel_at_period_end, false)) AS cancelada,
               COALESCE(subscription_current_period_end, current_period_end) AS pago_ate
        FROM businesses WHERE id = ${c.business_id}::uuid FOR UPDATE
      `);
      const pagoAte = negocio[0]?.pago_ate;
      const status = statusAoVencer({
        status: c.status_assinatura_anterior,
        cobrancaAdiada: c.cobranca_adiada,
        assinaturaCancelada: negocio[0]?.cancelada ?? true,
        pagoAte: pagoAte ? new Date(pagoAte) : null,
        agora: new Date(),
      });
      // Assinatura cancelada na concessão e ainda com dias pagos: a rotina de expiração encerra no fim deles.
      const encerraNoFim = c.assinatura_cancelada && status !== 'incomplete';
      await tx.$executeRaw(Prisma.sql`
        UPDATE businesses
        SET plan = ${c.plano_anterior}, subscription_status = ${status}, cortesia_id = NULL,
            subscription_cancel_at_period_end = COALESCE(subscription_cancel_at_period_end, false) OR ${encerraNoFim}::boolean,
            updated_at = now()
        WHERE id = ${c.business_id}::uuid AND cortesia_id = ${id}::uuid
      `);
      return c;
    });
  },

  async expiradas(agora: Date): Promise<LinhaCortesia[]> {
    return prisma.$queryRaw<LinhaCortesia[]>(Prisma.sql`
      SELECT ${COLUNAS} FROM cortesias c LEFT JOIN embaixadores e ON e.id = c.embaixador_id
      WHERE c.situacao = 'ativa' AND c.fim IS NOT NULL AND c.fim <= ${agora}
      ORDER BY c.fim ASC
    `);
  },

  async doNegocio(businessId: string): Promise<LinhaCortesia[]> {
    return prisma.$queryRaw<LinhaCortesia[]>(Prisma.sql`
      SELECT ${COLUNAS} FROM cortesias c LEFT JOIN embaixadores e ON e.id = c.embaixador_id
      WHERE c.business_id = ${businessId}::uuid
      ORDER BY c.inicio DESC, c.concedida_em DESC
    `);
  },
};
