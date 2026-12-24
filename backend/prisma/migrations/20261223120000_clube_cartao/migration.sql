-- Clube no cartão com renovação automática (assinatura do Mercado Pago do salão).
-- Só acrescenta: nada muda para quem usa o clube no Pix.
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "clube_cartao_automatico" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "clube_contratos" ADD COLUMN IF NOT EXISTS "forma_cobranca" VARCHAR(10) NOT NULL DEFAULT 'pix';
ALTER TABLE "clube_contratos" ADD COLUMN IF NOT EXISTS "assinatura_gateway_id" VARCHAR(64);
ALTER TABLE "clube_contratos" ADD COLUMN IF NOT EXISTS "assinatura_status" VARCHAR(16);
-- Assinatura que ainda não virou a do contrato: link do cartão à espera da cliente, ou troca cuja antiga não cancelou.
ALTER TABLE "clube_contratos" ADD COLUMN IF NOT EXISTS "assinatura_pendente_id" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "clube_contratos_assinatura_gateway_id_key" ON "clube_contratos"("assinatura_gateway_id");

ALTER TABLE "clube_cobrancas" ADD COLUMN IF NOT EXISTS "pagamento_gateway_id" VARCHAR(64);
ALTER TABLE "clube_cobrancas" ADD COLUMN IF NOT EXISTS "pix_gateway_id" VARCHAR(64);
ALTER TABLE "clube_cobrancas" ADD COLUMN IF NOT EXISTS "motivo_recusa" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "clube_cobrancas_pagamento_gateway_id_key" ON "clube_cobrancas"("pagamento_gateway_id");

-- Estornos já pedidos: o aviso repetido do Mercado Pago não estorna de novo.
CREATE TABLE IF NOT EXISTS "clube_estornos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "pagamento_gateway_id" VARCHAR(64) NOT NULL,
    "valor" DECIMAL(10,2) NOT NULL,
    -- pedido: ainda não confirmado no Mercado Pago (a rotina tenta de novo); feito: devolvido.
    "status" VARCHAR(10) NOT NULL DEFAULT 'pedido',
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "clube_estornos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "clube_estornos_pagamento_gateway_id_key" ON "clube_estornos"("pagamento_gateway_id");
CREATE INDEX IF NOT EXISTS "clube_estornos_business_id_idx" ON "clube_estornos"("business_id", "status");
