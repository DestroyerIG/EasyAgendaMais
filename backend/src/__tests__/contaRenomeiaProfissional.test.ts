import { vi, describe, it, expect, beforeEach } from 'vitest';

const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: queryRaw } }));

const { businessSettingsRepository } = await import('../repositories/businessSettingsRepository.js');

type Sql = { sql?: string; strings?: string[]; values?: unknown[] };
const textoDe = (q: Sql): string => (q.sql ?? (q.strings ?? []).join('?')).replace(/\s+/g, ' ');

const payload = {
  businessName: 'Studio Bela', ownerName: 'Ana Souza', whatsapp: '83999998888', cpfCnpj: '52998224725',
  email: 'dona@x.com', emailChanged: false,
};

describe('salvar os dados da conta renomeia a profissional criada com o e-mail', () => {
  beforeEach(() => {
    queryRaw.mockReset();
    queryRaw.mockResolvedValue([{ id: 'b1', business_name: 'Studio Bela', owner_name: 'Ana Souza', whatsapp: '', cpf_cnpj: '', email: 'dona@x.com' }]);
  });

  it('troca só o nome igual ao e-mail atual do negócio pelo nome da dona', async () => {
    await businessSettingsRepository.updateAccountProfile('b1', 'u1', payload);
    const renomeia = queryRaw.mock.calls.map(([q]) => q as Sql).find((q) => /UPDATE professionals/i.test(textoDe(q)));
    expect(renomeia).toBeDefined();
    const sql = textoDe(renomeia!);
    expect(sql).toMatch(/lower\(trim\(p\.name\)\) = lower\(trim\(b\.email\)\)/);
    expect(sql).toMatch(/u\.blocked = false/);
    expect(renomeia!.values).toContain('Ana Souza');
    expect(renomeia!.values).toContain('b1');
    // Antes de trocar o e-mail do negócio: compara com o e-mail que estava lá.
    const ordem = queryRaw.mock.calls.map(([q]) => textoDe(q as Sql));
    expect(ordem.findIndex((s) => /UPDATE professionals/i.test(s))).toBeLessThan(ordem.findIndex((s) => /UPDATE businesses/i.test(s)));
  });

  it('nome da dona com @ não renomeia ninguém', async () => {
    await businessSettingsRepository.updateAccountProfile('b1', 'u1', { ...payload, ownerName: 'dona@x.com' });
    expect(queryRaw.mock.calls.some(([q]) => /UPDATE professionals/i.test(textoDe(q as Sql)))).toBe(false);
  });
});
