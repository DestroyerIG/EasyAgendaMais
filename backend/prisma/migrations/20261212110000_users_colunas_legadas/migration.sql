-- Colunas de users que o schema.prisma tem e nenhuma migração criava: em produção elas vieram da
-- legacy-migrations/migration_v16. Num banco vazio, a 20261212120000_auth_proprio parava por falta
-- de auth_provider, por isso esta vem antes dela na ordem.
-- Em bancos que já têm as colunas (produção), tudo aqui é no-op.

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(50) NOT NULL DEFAULT 'email';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_identity_sync_at TIMESTAMP(3);
