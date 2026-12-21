-- Programa de embaixadores: grátis enquanto houver 3 indicados ativos.
-- garantida_ate: prazo concedido pelo admin, que a rotina nunca encurta. As demais marcam a gratuidade
-- automática (conquista, tolerância de 30 dias para repor) e os e-mails já enviados.
ALTER TABLE "cortesias"
    ADD COLUMN "garantida_ate" TIMESTAMPTZ(6),
    ADD COLUMN "conquistada_em" TIMESTAMPTZ(6),
    ADD COLUMN "conquista_avisada_em" TIMESTAMPTZ(6),
    ADD COLUMN "tolerancia_desde" TIMESTAMPTZ(6),
    ADD COLUMN "tolerancia_avisada_em" TIMESTAMPTZ(6),
    ADD COLUMN "termino_avisado_em" TIMESTAMPTZ(6);

UPDATE "cortesias" SET "garantida_ate" = "fim";
