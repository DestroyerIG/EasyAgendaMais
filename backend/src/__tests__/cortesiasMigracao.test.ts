import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = () =>
  readFileSync(resolve(process.cwd(), 'prisma/migrations/20261214130000_cortesias/migration.sql'), 'utf-8');

describe('migração de cortesias', () => {
  it('cria a tabela com situação e plano restritos', () => {
    const s = sql();
    expect(s).toContain('CREATE TABLE "cortesias"');
    expect(s).toContain(`CHECK ("situacao" IN ('ativa', 'renovada', 'vencida', 'encerrada'))`);
    expect(s).toContain(`CHECK ("plano" IN ('basico', 'profissional', 'premium'))`);
  });

  it('no máximo uma cortesia ativa por negócio', () => {
    expect(sql()).toContain(
      `CREATE UNIQUE INDEX "cortesias_business_ativa_key" ON "cortesias"("business_id") WHERE "situacao" = 'ativa'`,
    );
  });

  it('indexa a rotina de vencimento, liga o negócio e o RLS', () => {
    const s = sql();
    expect(s).toContain('CREATE INDEX "cortesias_situacao_fim_idx" ON "cortesias"("situacao", "fim");');
    expect(s).toContain('ALTER TABLE "businesses" ADD COLUMN "cortesia_id" UUID');
    expect(s).toContain('ALTER TABLE public.cortesias ENABLE ROW LEVEL SECURITY;');
  });
});
