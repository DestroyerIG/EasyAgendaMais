import { describe, it, expect, vi, beforeEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({ appointment: { findMany: vi.fn() }, service: { findFirst: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));

const { appointmentsPrismaRepository } = await import('../modules/appointments/appointments.repository.js');

describe('ocupação de horário inclui quem está em atendimento', () => {
  beforeEach(() => vi.clearAllMocks());

  it('hasConflict considera em_atendimento', async () => {
    prismaMock.appointment.findMany.mockResolvedValue([]);
    await appointmentsPrismaRepository.hasConflict({ businessId: 'b1', professionalId: 'p1', serviceId: 's1', date: '2026-10-13', time: '10:00' });
    const where = prismaMock.appointment.findMany.mock.calls[0][0].where;
    expect(where.OR).toContainEqual({ status: { in: ['confirmado', 'em_atendimento'] } });
  });

  it('getBookedRanges considera em_atendimento', async () => {
    prismaMock.appointment.findMany.mockResolvedValue([]);
    await appointmentsPrismaRepository.getBookedRanges('b1', 'p1', '2026-10-13');
    const where = prismaMock.appointment.findMany.mock.calls[0][0].where;
    expect(where.OR).toContainEqual({ status: { in: ['confirmado', 'em_atendimento'] } });
  });
});
