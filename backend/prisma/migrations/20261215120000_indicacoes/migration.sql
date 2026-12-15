-- Programa de embaixadores (etapa 3): quem indicou cada negócio novo e o desconto do indicado.
CREATE TABLE "indicacoes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "embaixador_id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "origem" VARCHAR(10) NOT NULL,
    "situacao" VARCHAR(20) NOT NULL DEFAULT 'valida',
    "motivo" VARCHAR(20),
    "desconto_percentual" INTEGER NOT NULL DEFAULT 0,
    "desconto_usado_em" TIMESTAMPTZ(6),
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "indicacoes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "indicacoes_origem_check" CHECK ("origem" IN ('link', 'codigo')),
    CONSTRAINT "indicacoes_situacao_check" CHECK ("situacao" IN ('valida', 'autoindicacao'))
);

CREATE UNIQUE INDEX "indicacoes_business_id_key" ON "indicacoes"("business_id");
CREATE INDEX "indicacoes_embaixador_id_idx" ON "indicacoes"("embaixador_id");

ALTER TABLE "indicacoes" ADD CONSTRAINT "indicacoes_embaixador_id_fkey" FOREIGN KEY ("embaixador_id") REFERENCES "embaixadores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "indicacoes" ADD CONSTRAINT "indicacoes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public.indicacoes ENABLE ROW LEVEL SECURITY;

-- A indicação espera aqui até a pessoa confirmar o e-mail (mesmo em outro aparelho).
ALTER TABLE public.pending_registrations
    ADD COLUMN "indicado_por" UUID,
    ADD COLUMN "indicacao_origem" VARCHAR(10);
ALTER TABLE public.pending_registrations ADD CONSTRAINT "pending_registrations_indicado_por_fkey" FOREIGN KEY ("indicado_por") REFERENCES "embaixadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
