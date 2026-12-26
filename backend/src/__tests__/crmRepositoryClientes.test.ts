import { it, expect, vi } from 'vitest';

const db = vi.hoisted(() => ({ client: { findMany: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: db }));

const { crmRepository } = await import('../modules/crm/crm.repository.js');

const row = (id: string, importacaoId: string | null, agendamentos: number) => ({
  id, name: id, phone: '11987654321', email: null, birthDate: null, createdAt: new Date('2026-12-01T00:00:00Z'), active: true,
  tags: [], consents: [], importacaoId, _count: { appointments: agendamentos },
});

it('clientes marca importada sem agendamento', async () => {
  db.client.findMany.mockResolvedValue([row('manual', null, 0), row('imp', 'i1', 0), row('impAgendou', 'i1', 2)]);
  const r = await crmRepository.clientes('b1');
  expect(r.map((c) => [c.id, c.importadaSemAgendamento])).toEqual([['manual', false], ['imp', true], ['impAgendou', false]]);
  expect(db.client.findMany.mock.calls[0][0].select).toMatchObject({ importacaoId: true, _count: { select: { appointments: true } } });
});
