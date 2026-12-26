-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "importacao_id" UUID;

-- CreateTable
CREATE TABLE "client_importacoes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "business_id" UUID NOT NULL,
    "user_id" UUID,
    "arquivo" VARCHAR(255) NOT NULL,
    "total_linhas" INTEGER NOT NULL,
    "cadastradas" INTEGER NOT NULL DEFAULT 0,
    "completadas" INTEGER NOT NULL DEFAULT 0,
    "repetidas" INTEGER NOT NULL DEFAULT 0,
    "com_problema" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "desfeita_em" TIMESTAMP(3),

    CONSTRAINT "client_importacoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "client_importacoes_business_id_created_at_idx" ON "client_importacoes"("business_id", "created_at");

-- CreateIndex
CREATE INDEX "clients_importacao_id_idx" ON "clients"("importacao_id");

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_importacao_id_fkey" FOREIGN KEY ("importacao_id") REFERENCES "client_importacoes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_importacoes" ADD CONSTRAINT "client_importacoes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

