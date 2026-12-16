import { describe, it, expect, vi, beforeEach } from 'vitest';

/** Um agendamento que segura o horário da profissional. */
const db = vi.hoisted(() => ({ appointment: { findMany: vi.fn() }, service: { findFirst: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: db }));

const { appointmentsPrismaRepository: repo } = await import('../modules/appointments/appointments.repository.js');
const { generateAvailableTimeSlots } = await import('../services/scheduleSettingsService.js');

const marcado = (hora: string, durationMinutes: number) => ({
  time: new Date(`1970-01-01T${hora}:00Z`), service: { durationMinutes },
});
const pedir = (time: string, extra: { excludeId?: string } = {}) => repo.hasConflict({
  businessId: 'b1', professionalId: 'p1', serviceId: 's1', date: '2030-01-09', time, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.appointment.findMany.mockResolvedValue([marcado('15:00', 35)]);
  db.service.findFirst.mockResolvedValue({ durationMinutes: 25 });
});

describe('hasConflict compara o período inteiro, não só a hora de início', () => {
  it.each([
    ['14:35', false, 'termina exatamente quando o outro começa'],
    ['14:40', true, 'termina depois que o outro começou'],
    ['15:00', true, 'começa junto'],
    ['15:05', true, 'começa no meio do outro'],
    ['15:30', true, 'começa nos últimos 5 minutos do outro'],
    ['15:35', false, 'começa exatamente quando o outro termina'],
  ])('%s → %s (%s)', async (hora, esperado) => {
    expect(await pedir(hora)).toBe(esperado);
  });

  it('um serviço longo não pode engolir um curto já marcado', async () => {
    db.service.findFirst.mockResolvedValue({ durationMinutes: 120 });
    expect(await pedir('14:00')).toBe(true);
  });

  it('aceita a hora com segundos', async () => {
    expect(await pedir('15:05:00')).toBe(true);
  });

  it('na remarcação, o próprio agendamento fica fora da comparação', async () => {
    await pedir('15:10', { excludeId: 'a1' });
    expect(db.appointment.findMany.mock.calls[0]![0].where.NOT).toEqual({ id: 'a1' });
  });

  it('consulta pela conexão recebida, para valer dentro da trava do dia', async () => {
    const tx = { appointment: { findMany: vi.fn().mockResolvedValue([]) }, service: { findFirst: vi.fn().mockResolvedValue({ durationMinutes: 25 }) } };
    await repo.hasConflict({ businessId: 'b1', professionalId: 'p1', serviceId: 's1', date: '2030-01-09', time: '15:00' }, tx as never);
    expect(tx.appointment.findMany).toHaveBeenCalled();
    expect(db.appointment.findMany).not.toHaveBeenCalled();
  });
});

describe('horários oferecidos', () => {
  const agenda = (slotIntervalMinutes: number) => ({ openingTime: '08:00', closingTime: '18:00', slotIntervalMinutes });
  const oferecer = async (intervalo: number, duracao: number) => generateAvailableTimeSlots(agenda(intervalo), '2030-01-09', {
    serviceDurationMinutes: duracao, blockedRanges: await repo.getBookedRanges('b1', 'p1', '2030-01-09'),
  });

  it.each([[0, 25], [0, 35], [15, 25], [15, 60], [30, 35]])(
    'com intervalo %i e serviço de %i min, nenhum horário cruza o agendamento das 15:00 às 15:35',
    async (intervalo, duracao) => {
      const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
      const livres = await oferecer(intervalo, duracao);
      expect(livres.length).toBeGreaterThan(0);
      expect(livres.filter((h) => min(h) < 935 && min(h) + duracao > 900)).toEqual([]);
    },
  );
});
