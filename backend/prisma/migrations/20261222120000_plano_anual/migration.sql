-- Plano anual: cada compra, renovação ou upgrade é um contrato. Um pagamento libera 12 meses.
-- businesses.ciclo diz se a assinatura atual é mensal ou anual; todo negócio que já existe fica no mensal.
CREATE TABLE "contratos_anuais" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_id" UUID NOT NULL,
    "plano" VARCHAR(50) NOT NULL,
    "finalidade" VARCHAR(20) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'aguardando',
    "valor_tabela" DECIMAL(10,2) NOT NULL,
    "desconto" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "valor_total" DECIMAL(10,2) NOT NULL,
    "forma" VARCHAR(20) NOT NULL,
    "parcelas" INTEGER,
    "cupom" VARCHAR(50),
    "indicacao" BOOLEAN NOT NULL DEFAULT false,
    "checkout_id" VARCHAR(255),
    "provider_payment_id" VARCHAR(255),
    "provider_installment_id" VARCHAR(255),
    "inicio" TIMESTAMPTZ(6),
    "fim" TIMESTAMPTZ(6),
    "estado_anterior" JSONB,
    "limpeza_pendente" BOOLEAN NOT NULL DEFAULT false,
    "alerta" TEXT,
    "alerta_em" TIMESTAMPTZ(6),
    "aviso_30_em" TIMESTAMPTZ(6),
    "aviso_7_em" TIMESTAMPTZ(6),
    "pago_em" TIMESTAMPTZ(6),
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "contratos_anuais_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "contratos_anuais_plano_check" CHECK ("plano" IN ('basico','profissional','premium')),
    CONSTRAINT "contratos_anuais_finalidade_check" CHECK ("finalidade" IN ('compra','renovacao','upgrade')),
    CONSTRAINT "contratos_anuais_status_check" CHECK ("status" IN ('aguardando','pago','estornado','contestado','cancelado')),
    CONSTRAINT "contratos_anuais_forma_check" CHECK ("forma" IN ('card','pix'))
);

CREATE UNIQUE INDEX "contratos_anuais_checkout_id_key" ON "contratos_anuais"("checkout_id");
CREATE UNIQUE INDEX "contratos_anuais_provider_payment_id_key" ON "contratos_anuais"("provider_payment_id");
CREATE UNIQUE INDEX "contratos_anuais_provider_installment_id_key" ON "contratos_anuais"("provider_installment_id");
CREATE INDEX "contratos_anuais_business_id_status_idx" ON "contratos_anuais"("business_id", "status");
CREATE INDEX "contratos_anuais_status_fim_idx" ON "contratos_anuais"("status", "fim");

ALTER TABLE "contratos_anuais" ADD CONSTRAINT "contratos_anuais_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "businesses" ADD COLUMN "ciclo" VARCHAR(10) NOT NULL DEFAULT 'mensal';
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_ciclo_check" CHECK ("ciclo" IN ('mensal','anual'));

ALTER TABLE public.contratos_anuais ENABLE ROW LEVEL SECURITY;
