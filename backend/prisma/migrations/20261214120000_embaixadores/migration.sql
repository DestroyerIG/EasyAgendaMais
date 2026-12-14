-- Programa de embaixadores (etapa 1): candidaturas e aprovação no SuperAdmin.
CREATE TABLE "embaixadores" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_id" UUID,
    "nome" VARCHAR(120) NOT NULL,
    "whatsapp" VARCHAR(20) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "cidade" VARCHAR(80) NOT NULL,
    "uf" CHAR(2) NOT NULL,
    "perfil" VARCHAR(20) NOT NULL,
    "segmento" VARCHAR(30) NOT NULL,
    "rede_social" VARCHAR(120),
    "seguidores" INTEGER,
    "plano_divulgacao" TEXT NOT NULL,
    "ja_usa" BOOLEAN NOT NULL DEFAULT false,
    "apelido" VARCHAR(30) NOT NULL,
    "aceitou_termos_em" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pendente',
    "motivo_recusa" TEXT,
    "decidido_em" TIMESTAMPTZ(6),
    "decidido_por" UUID,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "embaixadores_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "embaixadores_status_check" CHECK ("status" IN ('pendente', 'aprovado', 'recusado', 'pausado', 'encerrado')),
    CONSTRAINT "embaixadores_perfil_check" CHECK ("perfil" IN ('dono', 'profissional', 'influenciador', 'educador', 'outro')),
    CONSTRAINT "embaixadores_segmento_check" CHECK ("segmento" IN ('barbearia', 'salao', 'nail', 'estetica', 'cilios_sobrancelhas', 'outro'))
);

-- Apelido reservado enquanto a candidatura não for recusada: quem foi recusado pode tentar de novo.
CREATE UNIQUE INDEX "embaixadores_apelido_ativo_key" ON "embaixadores"("apelido") WHERE "status" <> 'recusado';
CREATE INDEX "embaixadores_status_criado_em_idx" ON "embaixadores"("status", "criado_em" DESC);
CREATE INDEX "embaixadores_business_id_idx" ON "embaixadores"("business_id");

ALTER TABLE "embaixadores" ADD CONSTRAINT "embaixadores_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public.embaixadores ENABLE ROW LEVEL SECURITY;
