import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = readFileSync(
  resolve(process.cwd(), 'prisma/migrations/20261221120000_embaixadores_gratuidade/migration.sql'), 'utf-8',
);

it('só acrescenta colunas nulas e guarda o prazo já concedido', () => {
  for (const c of ['garantida_ate', 'conquistada_em', 'conquista_avisada_em', 'tolerancia_desde', 'tolerancia_avisada_em', 'termino_avisado_em']) {
    expect(sql).toMatch(new RegExp(`ADD COLUMN "${c}" TIMESTAMPTZ\\(6\\)[,;]`));
  }
  expect(sql).toContain('UPDATE "cortesias" SET "garantida_ate" = "fim"');
  expect(sql).not.toMatch(/\bDROP\b|\bDELETE\b|NOT NULL/i);
});
