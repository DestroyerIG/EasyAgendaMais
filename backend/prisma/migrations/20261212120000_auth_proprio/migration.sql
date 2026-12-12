-- Login próprio (sem Supabase Auth), etapa 1: só acrescenta. Nada é removido.
-- Plano: docs/design/auth-proprio-postgres.md

-- ID da conta Google (claim `sub`), para o login com Google feito pelo backend.
ALTER TABLE "users" ADD COLUMN "google_sub" VARCHAR(255);
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- Códigos de uso único mandados por e-mail. Só o hash é gravado.
-- confirmar_email: o cadastro ainda não tem usuário (está em pending_registrations), então vale pelo e-mail.
-- redefinir_senha: pelo usuário. trocar_email: usuário + o endereço novo.
CREATE TABLE "auth_codigos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tipo" VARCHAR(20) NOT NULL,
    "user_id" UUID,
    "email" VARCHAR(255),
    "token_hash" CHAR(64) NOT NULL,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "usado_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_codigos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "auth_codigos_alvo_check" CHECK (
        ("tipo" = 'confirmar_email' AND "email" IS NOT NULL)
        OR ("tipo" = 'redefinir_senha' AND "user_id" IS NOT NULL)
        OR ("tipo" = 'trocar_email' AND "user_id" IS NOT NULL AND "email" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "auth_codigos_token_hash_key" ON "auth_codigos"("token_hash");
CREATE INDEX "auth_codigos_user_id_tipo_idx" ON "auth_codigos"("user_id", "tipo");
CREATE INDEX "auth_codigos_email_tipo_idx" ON "auth_codigos"("email", "tipo");

ALTER TABLE "auth_codigos" ADD CONSTRAINT "auth_codigos_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public.auth_codigos ENABLE ROW LEVEL SECURITY;

-- Provedor de login. As regras antigas só aceitavam 'supabase' (legacy-migrations/migration_v16) ou os
-- valores da época (migration_v10). O login próprio grava 'senha', o Google grava 'google', e 'email'
-- é o padrão do schema.prisma. Saem todas as versões conhecidas da regra; entra uma com os valores
-- atuais e os antigos que ainda podem existir.
-- NOT VALID: as linhas que já existem não são relidas; toda gravação nova é conferida.
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS chk_users_auth_provider;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS chk_users_auth_provider_supabase_only;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_auth_provider_check;
ALTER TABLE public.users ADD CONSTRAINT users_auth_provider_valores
    CHECK (auth_provider IN ('senha', 'google', 'supabase', 'email', 'legacy', 'hybrid')) NOT VALID;

ALTER TABLE public.pending_registrations DROP CONSTRAINT IF EXISTS pending_registrations_auth_provider_check;
ALTER TABLE public.pending_registrations DROP CONSTRAINT IF EXISTS chk_pending_registrations_auth_provider;
ALTER TABLE public.pending_registrations DROP CONSTRAINT IF EXISTS chk_pending_registrations_auth_provider_supabase_only;
ALTER TABLE public.pending_registrations ADD CONSTRAINT pending_registrations_auth_provider_valores
    CHECK (auth_provider IN ('senha', 'google', 'supabase', 'email', 'legacy', 'hybrid')) NOT VALID;
