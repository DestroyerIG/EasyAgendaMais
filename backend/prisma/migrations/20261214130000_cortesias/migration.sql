-- Programa de embaixadores (etapa 2): cortesia de plano com prazo, concedida pelo SuperAdmin.
-- Cada concessão ou renovação é uma linha (histórico por período); businesses.cortesia_id aponta a ativa.
CREATE TABLE "cortesias" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_id" UUID NOT NULL,
    "embaixador_id" UUID,
    "plano" VARCHAR(50) NOT NULL,
    "inicio" TIMESTAMPTZ(6) NOT NULL,
    "fim" TIMESTAMPTZ(6),
    "motivo" TEXT NOT NULL,
    "plano_anterior" VARCHAR(50) NOT NULL,
    "status_assinatura_anterior" VARCHAR(50) NOT NULL,
    "cobranca_adiada" BOOLEAN NOT NULL DEFAULT false,
    "assinatura_cancelada" BOOLEAN NOT NULL DEFAULT false,
    "situacao" VARCHAR(20) NOT NULL DEFAULT 'ativa',
    "concedida_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "concedida_por" UUID,
    "encerrada_em" TIMESTAMPTZ(6),
    "encerrada_por" UUID,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "cortesias_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cortesias_situacao_check" CHECK ("situacao" IN ('ativa', 'renovada', 'vencida', 'encerrada')),
    CONSTRAINT "cortesias_plano_check" CHECK ("plano" IN ('basico', 'profissional', 'premium'))
);

CREATE UNIQUE INDEX "cortesias_business_ativa_key" ON "cortesias"("business_id") WHERE "situacao" = 'ativa';
CREATE INDEX "cortesias_business_id_inicio_idx" ON "cortesias"("business_id", "inicio" DESC);
CREATE INDEX "cortesias_situacao_fim_idx" ON "cortesias"("situacao", "fim");

ALTER TABLE "cortesias" ADD CONSTRAINT "cortesias_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cortesias" ADD CONSTRAINT "cortesias_embaixador_id_fkey" FOREIGN KEY ("embaixador_id") REFERENCES "embaixadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "businesses" ADD COLUMN "cortesia_id" UUID;
CREATE UNIQUE INDEX "businesses_cortesia_id_key" ON "businesses"("cortesia_id");
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_cortesia_id_fkey" FOREIGN KEY ("cortesia_id") REFERENCES "cortesias"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public.cortesias ENABLE ROW LEVEL SECURITY;
