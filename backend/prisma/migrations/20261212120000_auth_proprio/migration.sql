-- Login próprio (sem Supabase Auth), etapa 1: só acrescenta. Nada é removido.
-- Plano: docs/design/auth-proprio-postgres.md

-- ID da conta Google (claim `sub`), para o login com Google feito pelo backend.
ALTER TABLE "users" ADD COLUMN "google_sub" VARCHAR(255);
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- Códigos de uso único mandados por e-mail. Só o hash é gravado.
CREATE TABLE "auth_codigos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "email_destino" VARCHAR(255),
    "expira_em" TIMESTAMP(3) NOT NULL,
    "usado_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_codigos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "auth_codigos_tipo_check" CHECK ("tipo" IN ('confirmar_email', 'redefinir_senha', 'trocar_email'))
);

CREATE UNIQUE INDEX "auth_codigos_token_hash_key" ON "auth_codigos"("token_hash");
CREATE INDEX "auth_codigos_user_id_tipo_idx" ON "auth_codigos"("user_id", "tipo");

ALTER TABLE "auth_codigos" ADD CONSTRAINT "auth_codigos_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public.auth_codigos ENABLE ROW LEVEL SECURITY;
