import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = () =>
  readFileSync(resolve(process.cwd(), 'prisma/migrations/20261214120000_embaixadores/migration.sql'), 'utf-8');

describe('migração de embaixadores', () => {
  it('cria a tabela', () => {
    expect(sql()).toContain('CREATE TABLE "embaixadores"');
  });

  it('apelido único só entre candidaturas não recusadas', () => {
    expect(sql()).toContain(
      `CREATE UNIQUE INDEX "embaixadores_apelido_ativo_key" ON "embaixadores"("apelido") WHERE "status" <> 'recusado'`,
    );
  });

  it('restringe status, perfil e segmento', () => {
    const s = sql();
    expect(s).toContain(`"status" IN ('pendente', 'aprovado', 'recusado', 'pausado', 'encerrado')`);
    expect(s).toContain(`"perfil" IN ('dono', 'profissional', 'influenciador', 'educador', 'outro')`);
    expect(s).toContain(
      `"segmento" IN ('barbearia', 'salao', 'nail', 'estetica', 'cilios_sobrancelhas', 'outro')`,
    );
  });

  it('indexa a fila do admin e liga RLS', () => {
    const s = sql();
    expect(s).toContain('CREATE INDEX "embaixadores_status_criado_em_idx" ON "embaixadores"("status", "criado_em" DESC);');
    expect(s).toContain('ALTER TABLE public.embaixadores ENABLE ROW LEVEL SECURITY;');
  });
});
