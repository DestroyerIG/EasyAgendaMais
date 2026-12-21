import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = () =>
  readFileSync(resolve(process.cwd(), 'prisma/migrations/20261222120000_plano_anual/migration.sql'), 'utf-8');

describe('migração do plano anual', () => {
  it('cria contratos_anuais com finalidade, situação e plano restritos', () => {
    const s = sql();
    expect(s).toContain('CREATE TABLE "contratos_anuais"');
    expect(s).toContain(`CHECK ("finalidade" IN ('compra','renovacao','upgrade'))`);
    expect(s).toContain(`CHECK ("status" IN ('aguardando','pago','estornado','contestado','cancelado'))`);
    expect(s).toContain(`CHECK ("plano" IN ('basico','profissional','premium'))`);
  });

  it('todo negócio que já existe continua no mensal', () => {
    const s = sql();
    expect(s).toContain(`ADD COLUMN "ciclo" VARCHAR(10) NOT NULL DEFAULT 'mensal'`);
    expect(s).toContain(`CHECK ("ciclo" IN ('mensal','anual'))`);
  });

  it('um checkout, uma cobrança e um parcelamento pertencem a um contrato só', () => {
    for (const coluna of ['checkout_id', 'provider_payment_id', 'provider_installment_id']) {
      expect(sql()).toContain(`CREATE UNIQUE INDEX "contratos_anuais_${coluna}_key" ON "contratos_anuais"("${coluna}")`);
    }
  });

  it('liga o RLS e não altera nem apaga dados', () => {
    const s = sql().replace(/--.*$/gm, '');
    expect(s).toContain('ALTER TABLE public.contratos_anuais ENABLE ROW LEVEL SECURITY;');
    expect(s).not.toMatch(/\bDROP\b/i);
    expect(s).not.toMatch(/^\s*(UPDATE|DELETE|TRUNCATE)\b/im);
  });
});
