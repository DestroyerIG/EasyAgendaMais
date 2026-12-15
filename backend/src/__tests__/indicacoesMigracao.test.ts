import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = () =>
  readFileSync(resolve(process.cwd(), 'prisma/migrations/20261215120000_indicacoes/migration.sql'), 'utf-8');

describe('migração de indicações', () => {
  it('cria a tabela com origem e situação restritas e uma indicação por negócio', () => {
    const s = sql();
    expect(s).toContain('CREATE TABLE "indicacoes"');
    expect(s).toContain(`CHECK ("origem" IN ('link', 'codigo'))`);
    expect(s).toContain(`CHECK ("situacao" IN ('valida', 'autoindicacao'))`);
    expect(s).toContain('CREATE UNIQUE INDEX "indicacoes_business_id_key" ON "indicacoes"("business_id")');
    expect(s).toContain('ALTER TABLE public.indicacoes ENABLE ROW LEVEL SECURITY;');
  });

  it('guarda a indicação no cadastro pendente', () => {
    const s = sql();
    expect(s).toContain('ADD COLUMN "indicado_por" UUID');
    expect(s).toContain('ADD COLUMN "indicacao_origem" VARCHAR(10)');
  });
});
