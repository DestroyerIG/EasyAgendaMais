// Cria ou atualiza os usuários do sistema (admin da plataforma e o tenant de teste) no login
// próprio: senha com bcrypt direto em users.password_hash, e-mail já confirmado.
import { prisma } from '../config/prisma.js';
import { Prisma } from '@prisma/client';
import { authRepository } from '../repositories/authRepository.js';
import { refreshTokenRepository } from '../repositories/refreshTokenRepository.js';
import { subscriptionRepository } from '../repositories/subscriptionRepository.js';
import { hashSenha, conferirSenha } from '../modules/authProprio/senha.js';

interface SeedBusiness {
  name: string;
  ownerName: string;
  email: string;
  whatsapp: string;
  plan: string;
}

interface SeedAccount {
  key: string;
  email: string;
  password: string;
  role: string;
  business: SeedBusiness;
}

interface BusinessRecord {
  id: string;
  name: string;
  owner_name?: string;
  email?: string;
  whatsapp?: string;
  plan?: string;
  subscription_status?: string | null;
  subscription_current_period_start?: Date | null;
  subscription_current_period_end?: Date | null;
  subscription_cancel_at_period_end?: boolean | null;
  active?: boolean;
}

interface InternalUserRecord {
  id: string;
  email: string;
  role?: string;
  business_id?: string;
  [key: string]: unknown;
}

// As senhas NUNCA ficam no código: vêm de variáveis de ambiente e são exigidas só na execução do seed.
const seedPassword = (envName: string): string => {
  const value = String(process.env[envName] || '');
  if (value.length < 12) {
    throw new Error(
      `Defina ${envName} (mínimo de 12 caracteres) para executar seed:system-users. Não reutilize senhas de outros ambientes.`
    );
  }
  return value;
};

const ACCOUNTS: Record<string, SeedAccount> = {
  platformAdmin: {
    key: 'platform-admin',
    email: 'contato@easyconnectcg.com.br',
    get password(): string {
      return seedPassword('SEED_PLATFORM_ADMIN_PASSWORD');
    },
    role: 'platform_admin',
    business: {
      name: 'EasyAgenda Plataforma',
      ownerName: 'Equipe EasyAgenda',
      email: 'platform-admin@easyagenda.local',
      whatsapp: '5599999990000',
      plan: 'premium',
    },
  },
  premiumTenantAdmin: {
    key: 'premium-tenant-admin',
    email: 'teste@easyagenda.local',
    get password(): string {
      return seedPassword('SEED_TENANT_ADMIN_PASSWORD');
    },
    role: 'tenant_admin',
    business: {
      name: 'EasyAgenda Teste Premium',
      ownerName: 'Equipe EasyAgenda',
      email: 'tenant-premium@easyagenda.local',
      whatsapp: '5599999999999',
      plan: 'premium',
    },
  },
};

const normalizeEmail = (email: unknown): string => String(email || '').trim().toLowerCase();

const parseExecutionScope = (): string => {
  const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));

  if (!onlyArg) {
    return 'system-users';
  }

  const onlyValue = String(onlyArg.split('=')[1] || '').trim().toLowerCase();

  if (!['platform-admin', 'system-users'].includes(onlyValue)) {
    throw new Error(
      `Parametro --only invalido: ${onlyValue}. Use --only=platform-admin ou --only=system-users.`
    );
  }

  return onlyValue;
};

// O seed redefine senhas e confirma e-mails: nunca contra produção por engano.
const recusarEmProducao = (): void => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED_IN_PRODUCTION !== 'true') {
    throw new Error(
      'seed:system-users recusado com NODE_ENV=production. Defina ALLOW_SEED_IN_PRODUCTION=true apenas se for intencional.'
    );
  }
};

const findBusinessBySeedIdentity = async (
  { email, name }: { email: string; name: string }
): Promise<BusinessRecord | null> => {
  const result = await prisma.$queryRaw<BusinessRecord[]>(Prisma.sql`
    SELECT id, name, owner_name, email, whatsapp, plan, active
    FROM businesses
    WHERE LOWER(email) = LOWER(${email})
       OR LOWER(name) = LOWER(${name})
    ORDER BY CASE WHEN LOWER(email) = LOWER(${email}) THEN 0 ELSE 1 END
    LIMIT 1
  `);

  return result[0] || null;
};

const getBusinessById = async (businessId: string): Promise<BusinessRecord | null> => {
  const result = await prisma.$queryRaw<BusinessRecord[]>(Prisma.sql`
    SELECT id, name, owner_name, email, whatsapp, plan, subscription_status,
           subscription_current_period_start, subscription_current_period_end,
           subscription_cancel_at_period_end, active
    FROM businesses
    WHERE id = ${businessId}::uuid
    LIMIT 1
  `);

  return result[0] || null;
};

const ensureBusiness = async (seedBusiness: SeedBusiness): Promise<BusinessRecord | null> => {
  const existing = await findBusinessBySeedIdentity(seedBusiness);

  if (existing) {
    await prisma.$queryRaw(Prisma.sql`
      UPDATE businesses
      SET name = ${seedBusiness.name},
          owner_name = ${seedBusiness.ownerName},
          email = ${seedBusiness.email},
          whatsapp = ${seedBusiness.whatsapp},
          active = true,
          suspended_at = NULL,
          suspended_reason = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ${existing.id}::uuid
    `);

    console.log(`[db] business sincronizada: ${seedBusiness.name}`);
    return getBusinessById(existing.id);
  }

  const created = await authRepository.createBusiness(null, {
    name: seedBusiness.name,
    ownerName: seedBusiness.ownerName,
    email: seedBusiness.email,
    whatsapp: seedBusiness.whatsapp,
    plan: 'basico',
    desiredPlan: seedBusiness.plan,
  }) as unknown as BusinessRecord;

  console.log(`[db] business criada: ${seedBusiness.name}`);
  return getBusinessById(created.id);
};

const ensureBusinessPremiumPlan = async (businessId: string): Promise<void> => {
  const context = await subscriptionRepository.getBusinessBillingContext(businessId, null);

  if (!context) {
    throw new Error(`Business nao encontrada para assinatura: ${businessId}`);
  }

  const contextRecord = context as Record<string, unknown>;
  const now = new Date();
  const oneYearAhead = new Date(now);
  oneYearAhead.setFullYear(now.getFullYear() + 1);

  const currentPeriodStart = (contextRecord.subscription_current_period_start as Date | null) || now;
  const currentPeriodEnd = contextRecord.subscription_current_period_end
    ? new Date(contextRecord.subscription_current_period_end as string | Date)
    : oneYearAhead;

  const normalizedCurrentPeriodEnd = currentPeriodEnd > now ? currentPeriodEnd : oneYearAhead;

  await subscriptionRepository.updateSubscriptionState(
    businessId,
    {
      plan: 'premium',
      subscriptionStatus: 'active',
      currentPeriodStart,
      currentPeriodEnd: normalizedCurrentPeriodEnd,
      cancelAtPeriodEnd: false,
    },
    null
  );

  await prisma.$queryRaw(Prisma.sql`
    UPDATE businesses
    SET active = true,
        suspended_at = NULL,
        suspended_reason = NULL,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ${businessId}::uuid
  `);
};

const ensureInternalUser = async ({
  account,
  businessId,
}: {
  account: SeedAccount;
  businessId: string;
}): Promise<InternalUserRecord> => {
  const payload = {
    businessId,
    email: normalizeEmail(account.email),
    passwordHash: await hashSenha(account.password),
    emailVerified: true,
    authProvider: 'senha',
  };

  const user = account.role === 'platform_admin'
    ? await authRepository.upsertPlatformAdminUser(null, payload) as InternalUserRecord
    : await authRepository.upsertTenantAdminUser(null, payload) as InternalUserRecord;

  if (!user?.id) {
    throw new Error(`Falha ao persistir usuario interno: ${account.email}`);
  }

  // Senha nova: as sessões abertas com a senha antiga saem.
  await refreshTokenRepository.revokeUserRefreshTokens(user.id);

  return user;
};

const validateSyncedUser = async ({
  account,
  expectedBusinessId,
  shouldBePremium,
}: {
  account: SeedAccount;
  expectedBusinessId: string;
  shouldBePremium: boolean;
}): Promise<void> => {
  const email = account.email;
  const result = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT u.id,
           u.email,
           u.role,
           u.blocked,
           u.email_verified,
           u.password_hash,
           b.id as business_id,
           b.plan,
           b.subscription_status,
           b.active as business_active
    FROM users u
    JOIN businesses b ON b.id = u.business_id
    WHERE LOWER(u.email) = LOWER(${email})
    LIMIT 1
  `);

  const user = result[0] || null;

  if (!user) {
    throw new Error(`Validacao falhou: usuario nao encontrado (${email})`);
  }

  if (user.role !== account.role) {
    throw new Error(`Validacao falhou: role invalida para ${email} (${user.role})`);
  }

  if (user.blocked) {
    throw new Error(`Validacao falhou: usuario bloqueado (${email})`);
  }

  if (!user.email_verified) {
    throw new Error(`Validacao falhou: email_verified false (${email})`);
  }

  if (!(await conferirSenha(account.password, user.password_hash as string | null))) {
    throw new Error(`Validacao falhou: a senha gravada nao confere para ${email}`);
  }

  if (user.business_id !== expectedBusinessId) {
    throw new Error(`Validacao falhou: business_id divergente para ${email}`);
  }

  if (!user.business_active) {
    throw new Error(`Validacao falhou: business inativa para ${email}`);
  }

  if (shouldBePremium) {
    if (user.plan !== 'premium') {
      throw new Error(`Validacao falhou: plano invalido para ${email} (${user.plan})`);
    }

    if (user.subscription_status !== 'active') {
      throw new Error(
        `Validacao falhou: subscription_status invalido para ${email} (${user.subscription_status})`
      );
    }
  }
};

const resolveAccountsToRun = (scope: string): SeedAccount[] => {
  if (scope === 'platform-admin') {
    return [ACCOUNTS['platformAdmin']!];
  }

  return [ACCOUNTS['platformAdmin']!, ACCOUNTS['premiumTenantAdmin']!];
};

const run = async (): Promise<void> => {
  const scope = parseExecutionScope();
  const accountsToRun = resolveAccountsToRun(scope);

  console.log(`Iniciando seed de usuarios do sistema (scope=${scope})...`);

  try {
    recusarEmProducao();

    for (const account of accountsToRun) {
      console.log(`Processando conta: ${account.email}`);

      const business = await ensureBusiness(account.business);

      if (!business?.id) {
        throw new Error(`Falha ao garantir business para ${account.email}`);
      }

      await ensureBusinessPremiumPlan(business.id);

      const internalUser = await ensureInternalUser({
        account,
        businessId: business.id,
      });

      await validateSyncedUser({
        account,
        expectedBusinessId: business.id,
        shouldBePremium: true,
      });

      console.log(
        `[ok] usuario sincronizado: ${account.email} (role=${account.role}, userId=${internalUser.id})`
      );
    }

    console.log('Seed concluido com sucesso.');
  } catch (error) {
    console.error('Erro ao executar seed de usuarios do sistema:');
    console.error(error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
};

run();
