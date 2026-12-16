import { describe, it, expect, beforeEach, vi } from 'vitest';
import { prisma } from '../config/prisma.js';
import { appointmentsPrismaRepository } from '../modules/appointments/appointments.repository.js';

vi.mock('../config/prisma.js', () => ({
  prisma: {
    appointment: { findMany: vi.fn() },
    service: { findFirst: vi.fn().mockResolvedValue({ durationMinutes: 30 }) },
  },
}));

describe('hasConflict com aguardando_pagamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('considera aguardando_pagamento não expirado como conflito', async () => {
    (prisma.appointment.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { time: new Date('1970-01-01T14:00:00Z'), service: { durationMinutes: 30 } },
    ]);

    const result = await appointmentsPrismaRepository.hasConflict({
      businessId: 'biz-1', professionalId: 'prof-1', serviceId: 's1', date: '2026-10-24', time: '14:00',
    });

    expect(result).toBe(true);
    const whereArg = (prisma.appointment.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where;
    // Verify the exact OR array structure to prevent regressions
    expect(whereArg.OR).toEqual([
      { status: { in: ['confirmado', 'em_atendimento'] } },
      { status: 'aguardando_pagamento', expiresAt: { gt: expect.any(Date) } },
    ]);
  });
});

describe('getBookedRanges com aguardando_pagamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bloqueia slots de aguardando_pagamento não expirado', async () => {
    const now = new Date();
    const futureDate = new Date(now.getTime() + 3600000); // 1 hour in future

    (prisma.appointment.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        time: new Date('1970-01-01T14:00:00Z'),
        service: { durationMinutes: 45 },
      },
    ]);

    const result = await appointmentsPrismaRepository.getBookedRanges(
      'biz-1', 'prof-1', '2026-10-24'
    );

    expect(result).toEqual([{ start: '14:00', end: '14:45' }]);
    const whereArg = (prisma.appointment.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where;
    // Verify the OR array contains both confirmed and non-expired pending statuses
    expect(whereArg.OR).toEqual([
      { status: { in: ['confirmado', 'em_atendimento'] } },
      { status: 'aguardando_pagamento', expiresAt: { gt: expect.any(Date) } },
    ]);
  });
});
