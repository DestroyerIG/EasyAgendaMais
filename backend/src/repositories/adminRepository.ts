import { prisma } from '../config/prisma.js';
import { Prisma } from '@prisma/client';

const getOrderBy = (
  sortBy: string,
  sortOrder: string,
  allowed: Record<string, string>
): string => {
  const normalizedField = allowed[sortBy] || allowed['created_at'];
  const normalizedOrder = sortOrder === 'asc' ? 'ASC' : 'DESC';
  return `${normalizedField} ${normalizedOrder}`;
};

const buildPaginationMeta = ({
  total,
  page,
  limit,
}: {
  total: number;
  page: number;
  limit: number;
}): { total: number; page: number; limit: number; totalPages: number } => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

export const adminRepository = {
  async updateTenantAccessStatus(
    _client: unknown = null,
    tenantId: string,
    { active, reason }: { active: boolean; reason?: string }
  ): Promise<unknown> {
    const result = await prisma.$queryRaw<Array<Record<string, unknown>>>(
      Prisma.sql`UPDATE businesses
       SET active = ${active},
           suspended_at = CASE WHEN ${active} = false THEN NOW() ELSE NULL END,
           suspended_reason = CASE WHEN ${active} = false THEN COALESCE(${reason || null}, suspended_reason) ELSE NULL END,
           updated_at = CURRENT_TIMESTAMP
        WHERE id = ${tenantId}::uuid
       RETURNING id, name, active, suspended_at, suspended_reason, updated_at`
    );

    return result[0] || null;
  },

  /**
   * Estende o teste grátis. A base é o maior entre o fim atual e agora, então
   * um teste vencido ganha os dias a partir de hoje. A coluna é timestamp sem
   * fuso e guarda UTC, por isso tudo é comparado em UTC.
   */
  async estenderTeste(tenantId: string, dias: number): Promise<Date | null> {
    const result = await prisma.$queryRaw<Array<{ fim: Date }>>(
      Prisma.sql`UPDATE businesses
       SET subscription_status = 'trialing',
           subscription_current_period_end =
             GREATEST(COALESCE(subscription_current_period_end, (NOW() AT TIME ZONE 'UTC')), (NOW() AT TIME ZONE 'UTC'))
             + make_interval(days => ${dias}::int),
           subscription_updated_at = NOW()
        WHERE id = ${tenantId}::uuid
       RETURNING (subscription_current_period_end AT TIME ZONE 'UTC') AS fim`
    );

    return result[0]?.fim ?? null;
  },

  async softDeleteTenant(
    _client: unknown = null,
    tenantId: string,
    reason?: string
  ): Promise<unknown> {
    const result = await prisma.$queryRaw<Array<Record<string, unknown>>>(
      Prisma.sql`UPDATE businesses
       SET active = false,
           suspended_at = NOW(),
           suspended_reason = COALESCE(${reason || null}, 'soft_deleted'),
           updated_at = CURRENT_TIMESTAMP
        WHERE id = ${tenantId}::uuid
       RETURNING id, name, active, suspended_at, suspended_reason, updated_at`
    );

    return result[0] || null;
  },

  /** O que a exclusão definitiva precisa saber antes de apagar: o negócio e as pessoas com login. */
  async dadosParaExclusao(tenantId: string): Promise<{
    id: string;
    nome: string;
    email: string | null;
    usuarios: Array<{ id: string; email: string; supabaseUserId: string | null }>;
  } | null> {
    const negocio = await prisma.$queryRaw<Array<{ id: string; name: string; email: string | null }>>(
      Prisma.sql`SELECT id, name, email FROM businesses WHERE id = ${tenantId}::uuid`
    );
    if (!negocio[0]) return null;

    const usuarios = await prisma.$queryRaw<Array<{ id: string; email: string; supabase_user_id: string | null }>>(
      Prisma.sql`SELECT id, email, supabase_user_id FROM users WHERE business_id = ${tenantId}::uuid`
    );

    return {
      id: negocio[0].id,
      nome: negocio[0].name,
      email: negocio[0].email,
      usuarios: usuarios.map((u) => ({ id: u.id, email: u.email, supabaseUserId: u.supabase_user_id })),
    };
  },

  /**
   * Apaga o negócio de vez, numa transação. As tabelas ligadas ao negócio caem junto (ON DELETE
   * CASCADE). O caixa vai antes porque cash_sessions e cash_movements prendem users com RESTRICT.
   * Os cadastros pendentes dos e-mails também saem, senão o novo cadastro reaproveitaria os dados.
   */
  async excluirNegocioDefinitivo(tenantId: string, emails: string[]): Promise<boolean> {
    const emailsMinusculos = emails.map((e) => e.toLowerCase());
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`DELETE FROM cash_movements WHERE business_id = ${tenantId}::uuid`);
      await tx.$executeRaw(Prisma.sql`DELETE FROM cash_sessions WHERE business_id = ${tenantId}::uuid`);
      if (emailsMinusculos.length > 0) {
        await tx.$executeRaw(
          Prisma.sql`DELETE FROM pending_registrations WHERE LOWER(email) IN (${Prisma.join(emailsMinusculos)})`
        );
      }
      const apagados = await tx.$executeRaw(Prisma.sql`DELETE FROM businesses WHERE id = ${tenantId}::uuid`);
      return apagados > 0;
    });
  },

  async getUserContext(userId: string): Promise<unknown> {
    const result = await prisma.$queryRaw<Array<Record<string, unknown>>>(
      Prisma.sql`SELECT
        u.id,
        u.email,
        u.role,
        u.blocked,
        u.blocked_at,
        u.blocked_reason,
        u.business_id,
        b.name AS business_name,
        b.active AS business_active
       FROM users u
       JOIN businesses b ON b.id = u.business_id
        WHERE u.id = ${userId}::uuid`
    );

    return result[0] || null;
  },

  async setUserBlockedStatus(
    _client: unknown = null,
    userId: string,
    { blocked, reason }: { blocked: boolean; reason?: string }
  ): Promise<unknown> {
    const result = await prisma.$queryRaw<Array<Record<string, unknown>>>(
      Prisma.sql`UPDATE users
       SET blocked = ${blocked},
           blocked_at = CASE WHEN ${blocked} = true THEN NOW() ELSE NULL END,
           blocked_reason = CASE WHEN ${blocked} = true THEN ${reason || null} ELSE NULL END,
           updated_at = CURRENT_TIMESTAMP
        WHERE id = ${userId}::uuid
       RETURNING id, email, role, business_id, blocked, blocked_at, blocked_reason`
    );

    return result[0] || null;
  },

  async revokeUserRefreshTokens(_client: unknown = null, userId: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },

  async revokeTenantRefreshTokens(_client: unknown = null, tenantId: string): Promise<void> {
    const users = await prisma.user.findMany({
      where: { businessId: tenantId },
      select: { id: true },
    });

    const userIds = users.map((u) => u.id);

    if (userIds.length > 0) {
      await prisma.refreshToken.updateMany({
        where: {
          userId: { in: userIds },
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });
    }
  },

  async listSubscriptions(filters: Record<string, unknown> = {}): Promise<unknown> {
    const {
      search,
      status,
      plan,
      overdueOnly,
      sortBy = 'updated_at',
      sortOrder = 'desc',
      page = 1,
      limit = 20,
    } = filters as {
      search?: string;
      status?: string;
      plan?: string;
      overdueOnly?: boolean;
      sortBy?: string;
      sortOrder?: string;
      page?: number;
      limit?: number;
    };

    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (search) {
      params.push(`%${(search as string).toLowerCase()}%`);
      whereClauses.push(`(LOWER(b.name) LIKE $${params.length} OR LOWER(b.email) LIKE $${params.length})`);
    }

    if (status) {
      params.push(status);
      whereClauses.push(`b.subscription_status = $${params.length}`);
    }

    if (plan) {
      params.push(plan);
      whereClauses.push(`b.plan = $${params.length}`);
    }

    if (overdueOnly === true) {
      whereClauses.push(`b.subscription_status IN ('past_due', 'unpaid', 'incomplete')`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const orderBy = getOrderBy(sortBy as string, sortOrder as string, {
      updated_at: 'b.subscription_updated_at',
      subscription_current_period_end: 'b.subscription_current_period_end',
      name: 'b.name',
    });

    const pageNum = page as number;
    const limitNum = limit as number;
    const offset = (pageNum - 1) * limitNum;

    const dataQuery = `
      SELECT
        b.id AS tenant_id,
        b.name,
        b.email,
        b.plan,
        b.subscription_status,
        b.subscription_current_period_start,
        b.subscription_current_period_end,
        b.subscription_cancel_at_period_end,
        b.subscription_updated_at,
        b.active,
        owner_user.email AS owner_user_email
      FROM businesses b
      LEFT JOIN LATERAL (
        SELECT u.email
        FROM users u
        WHERE u.business_id = b.id
        ORDER BY
          CASE
            WHEN u.role = 'tenant_admin' THEN 0
            WHEN u.role = 'admin' THEN 1
            ELSE 2
          END,
          u.created_at ASC
        LIMIT 1
      ) owner_user ON true
      ${whereSql}
      ORDER BY ${orderBy}
      LIMIT $${params.length + 1}
      OFFSET $${params.length + 2}
    `;

    const countQuery = `
      SELECT COUNT(*)::int AS total
      FROM businesses b
      ${whereSql}
    `;

    const [dataResult, countResult] = await Promise.all([
      prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(dataQuery, ...params, limitNum, offset),
      prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(countQuery, ...params),
    ]);

    const total = (countResult[0] as Record<string, unknown>)?.['total'] as number || 0;

    return {
      data: dataResult,
      meta: buildPaginationMeta({ total, page: pageNum, limit: limitNum }),
    };
  },

  async getClient(): Promise<unknown> {
    return null;
  },
};
