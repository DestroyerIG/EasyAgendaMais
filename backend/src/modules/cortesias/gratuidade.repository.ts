import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';

// SQL cru, no molde de cortesias.repository.ts.

export interface LinhaGratuidade {
  id: string;
  business_id: string;
  embaixador_id: string;
  fim: Date;
  garantida_ate: Date | null;
  conquistada_em: Date | null;
  tolerancia_desde: Date | null;
  assinatura_cancelada: boolean;
}

export interface LinhaSemCortesia {
  embaixador_id: string;
  business_id: string;
  plano_atual: string;
  subscription_status: string | null;
  ativo: boolean;
  ultima_situacao: string | null;
  plano_cortesia: string | null;
}

export interface LinhaAviso {
  id: string;
  embaixador_id: string;
  email: string;
  nome: string;
  fim: Date;
  aprovado: boolean;
  cobranca_volta: boolean;
}

interface Mudanca {
  id: string;
  /** Fim lido no início: se mudou no meio (admin renovou, outra rotina), nada é gravado. */
  fimLido: Date;
  fim: Date;
  /** Null quando a cobrança não foi movida. */
  cobrancaAdiada: boolean | null;
  agora: Date;
}

export type TipoAviso = 'conquista' | 'falta' | 'termino';
const COLUNA_AVISO: Record<TipoAviso, Prisma.Sql> = {
  conquista: Prisma.sql`conquista_avisada_em`,
  falta: Prisma.sql`tolerancia_avisada_em`,
  termino: Prisma.sql`termino_avisado_em`,
};

/** A cortesia é do embaixador ligado a ela ou, se foi concedida antes de ligar, do embaixador do negócio. */
const DO_EMBAIXADOR = Prisma.sql`(c.embaixador_id = e.id OR (c.embaixador_id IS NULL AND c.business_id = e.business_id))`;

const avisos = (condicao: Prisma.Sql): Promise<LinhaAviso[]> =>
  prisma.$queryRaw<LinhaAviso[]>(Prisma.sql`
    SELECT DISTINCT ON (c.id) c.id, e.id AS embaixador_id, e.email, e.nome, c.fim, (e.status = 'aprovado') AS aprovado,
           (c.cobranca_adiada AND b.provider_subscription_id IS NOT NULL
             AND NOT COALESCE(b.subscription_cancel_at_period_end, false)) AS cobranca_volta
    FROM cortesias c
    JOIN embaixadores e ON ${DO_EMBAIXADOR}
    JOIN businesses b ON b.id = c.business_id
    WHERE c.conquistada_em IS NOT NULL AND e.status <> 'recusado' AND ${condicao}
    ORDER BY c.id, (e.status = 'aprovado') DESC, e.criado_em DESC
  `);

export const gratuidadeRepository = {
  /** Cortesias com prazo de embaixador aprovado. Negócio bloqueado fica fora: a cobrança dele não é ajustável. */
  ativas(): Promise<LinhaGratuidade[]> {
    return prisma.$queryRaw<LinhaGratuidade[]>(Prisma.sql`
      SELECT DISTINCT ON (c.id) c.id, c.business_id, e.id AS embaixador_id, c.fim, c.garantida_ate, c.conquistada_em,
             c.tolerancia_desde, c.assinatura_cancelada
      FROM cortesias c
      JOIN embaixadores e ON ${DO_EMBAIXADOR}
      JOIN businesses b ON b.id = c.business_id
      WHERE c.situacao = 'ativa' AND c.fim IS NOT NULL AND e.status = 'aprovado' AND b.active = true
      ORDER BY c.id, e.criado_em DESC
    `);
  },

  /** Embaixadores aprovados com conta e sem cortesia hoje, com a última que tiveram. */
  semCortesia(): Promise<LinhaSemCortesia[]> {
    return prisma.$queryRaw<LinhaSemCortesia[]>(Prisma.sql`
      SELECT DISTINCT ON (e.business_id) e.id AS embaixador_id, e.business_id, b.plan AS plano_atual,
             b.subscription_status, (b.active = true) AS ativo, u.situacao AS ultima_situacao, u.plano AS plano_cortesia
      FROM embaixadores e
      JOIN businesses b ON b.id = e.business_id
      LEFT JOIN LATERAL (
        SELECT c.situacao, c.plano FROM cortesias c WHERE c.business_id = e.business_id ORDER BY c.concedida_em DESC LIMIT 1
      ) u ON true
      WHERE e.status = 'aprovado' AND b.cortesia_id IS NULL
      ORDER BY e.business_id, e.criado_em DESC
    `);
  },

  async manter(m: Mudanca): Promise<boolean> {
    const n = await prisma.$executeRaw(Prisma.sql`
      UPDATE cortesias
      SET fim = ${m.fim}, conquistada_em = COALESCE(conquistada_em, ${m.agora}), tolerancia_desde = NULL,
          tolerancia_avisada_em = NULL, cobranca_adiada = COALESCE(${m.cobrancaAdiada}::boolean, cobranca_adiada),
          atualizado_em = now()
      WHERE id = ${m.id}::uuid AND situacao = 'ativa' AND fim = ${m.fimLido}
    `);
    return n > 0;
  },

  async tolerar(m: Mudanca): Promise<boolean> {
    const n = await prisma.$executeRaw(Prisma.sql`
      UPDATE cortesias
      SET fim = ${m.fim}, tolerancia_desde = ${m.agora}, tolerancia_avisada_em = NULL,
          cobranca_adiada = COALESCE(${m.cobrancaAdiada}::boolean, cobranca_adiada), atualizado_em = now()
      WHERE id = ${m.id}::uuid AND situacao = 'ativa' AND fim = ${m.fimLido}
    `);
    return n > 0;
  },

  conquistasSemAviso(): Promise<LinhaAviso[]> {
    return avisos(Prisma.sql`c.situacao = 'ativa' AND c.tolerancia_desde IS NULL AND c.conquista_avisada_em IS NULL AND e.status = 'aprovado'`);
  },

  faltasSemAviso(desdeAntesDe: Date): Promise<LinhaAviso[]> {
    return avisos(Prisma.sql`c.situacao = 'ativa' AND c.tolerancia_desde <= ${desdeAntesDe} AND c.tolerancia_avisada_em IS NULL AND e.status = 'aprovado'`);
  },

  terminosSemAviso(encerradaDepoisDe: Date): Promise<LinhaAviso[]> {
    return avisos(Prisma.sql`c.situacao = 'vencida' AND c.encerrada_em > ${encerradaDepoisDe} AND c.termino_avisado_em IS NULL AND b.cortesia_id IS NULL`);
  },

  async marcarAviso(id: string, tipo: TipoAviso): Promise<void> {
    await prisma.$executeRaw(Prisma.sql`UPDATE cortesias SET ${COLUNA_AVISO[tipo]} = now(), atualizado_em = now() WHERE id = ${id}::uuid`);
  },
};
