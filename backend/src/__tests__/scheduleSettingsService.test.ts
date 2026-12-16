import { vi, describe, it, beforeEach, expect } from 'vitest';

const mockFindOperationalSettingsByBusinessId = vi.hoisted(() => vi.fn());

vi.mock('../repositories/businessSettingsRepository.js', () => ({
  businessSettingsRepository: {
    findOperationalSettingsByBusinessId: mockFindOperationalSettingsByBusinessId,
  },
}));

vi.mock('../utils/logger.js', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

const {
  DEFAULT_SCHEDULE_SETTINGS,
  getBusinessScheduleSettings,
  isWithinBusinessHours,
  generateAvailableTimeSlots,
} = await import('../services/scheduleSettingsService.js');

describe('scheduleSettingsService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('aplica fallback seguro quando configuracao nao existe', async () => {
    mockFindOperationalSettingsByBusinessId.mockResolvedValue(null);

    const settings = await getBusinessScheduleSettings('tenant-fallback');

    expect(settings).toEqual(DEFAULT_SCHEDULE_SETTINGS);
  });

  it('o padrão de horário é o mesmo do banco (business_settings): 09:00-20:00, aceita encaixe, não confirma sozinho', () => {
    expect(DEFAULT_SCHEDULE_SETTINGS.openingTime).toBe('09:00');
    expect(DEFAULT_SCHEDULE_SETTINGS.closingTime).toBe('20:00');
    expect(DEFAULT_SCHEDULE_SETTINGS.allowWalkins).toBe(true);
    expect(DEFAULT_SCHEDULE_SETTINGS.autoConfirmAppointments).toBe(false);
  });

  it('valida expediente: 07:30 fora e 10:00 dentro do horario', () => {
    const settings = {
      openingTime: '08:00',
      closingTime: '18:00',
      slotIntervalMinutes: 30,
      allowWalkins: false,
      autoConfirmAppointments: true,
      timezone: 'America/Sao_Paulo',
    };

    const outside = isWithinBusinessHours(settings, new Date('2026-04-18T07:30:00-03:00'));
    const inside = isWithinBusinessHours(settings, new Date('2026-04-18T10:00:00-03:00'));

    expect(outside).toBe(false);
    expect(inside).toBe(true);
  });

  it('gera slots validos entre 08:00 e 18:00 com intervalo de 30 minutos sem ultrapassar fechamento', () => {
    const settings = {
      openingTime: '08:00',
      closingTime: '18:00',
      slotIntervalMinutes: 30,
      allowWalkins: false,
      autoConfirmAppointments: true,
      timezone: 'America/Sao_Paulo',
    };

    const slots = generateAvailableTimeSlots(
      settings,
      '2026-04-20',
      {
        serviceDurationMinutes: 30,
        blockedRanges: [{ start: '09:00', end: '09:30' }],
        currentDate: new Date('2026-04-18T10:00:00-03:00'),
      }
    );

    expect(slots[0]).toBe('08:00');
    expect(slots).toContain('17:30');
    expect(slots).not.toContain('18:00');
    expect(slots).not.toContain('18:30');
    expect(slots).not.toContain('09:00');
  });

  it('nao gera slots para dia fechado', () => {
    const settings = {
      openingTime: '08:00',
      closingTime: '18:00',
      slotIntervalMinutes: 30,
      diasAbertos: ['seg', 'ter', 'qua', 'qui', 'sex'],
      allowWalkins: false,
      autoConfirmAppointments: true,
      timezone: 'America/Sao_Paulo',
    };

    const slots = generateAvailableTimeSlots(settings, '2026-04-19', {
      serviceDurationMinutes: 30,
      currentDate: new Date('2026-04-18T10:00:00-03:00'),
    });

    expect(slots).toEqual([]);
  });

  it('trata intervalo zero como agenda continua pela duracao do servico', () => {
    const settings = {
      openingTime: '08:00',
      closingTime: '11:00',
      slotIntervalMinutes: 0,
      diasAbertos: ['seg', 'ter', 'qua', 'qui', 'sex'],
      allowWalkins: false,
      autoConfirmAppointments: true,
      timezone: 'America/Sao_Paulo',
    };

    const slots = generateAvailableTimeSlots(settings, '2026-04-20', {
      serviceDurationMinutes: 60,
      currentDate: new Date('2026-04-18T10:00:00-03:00'),
    });

    expect(slots).toEqual(['08:00', '09:00', '10:00']);
  });

  it('carrega configuracao dinamicamente sem cache e aplica mudanca apos salvar', async () => {
    mockFindOperationalSettingsByBusinessId
      .mockResolvedValueOnce({
        openingTime: '08:00',
        closingTime: '18:00',
        slotIntervalMinutes: 30,
        allowWalkins: false,
        autoConfirmAppointments: true,
        timezone: 'America/Sao_Paulo',
      })
      .mockResolvedValueOnce({
        openingTime: '09:00',
        closingTime: '21:00',
        slotIntervalMinutes: 20,
        allowWalkins: true,
        autoConfirmAppointments: false,
        timezone: 'America/Sao_Paulo',
      });

    const beforeUpdate = await getBusinessScheduleSettings('tenant-dynamic');
    const afterUpdate = await getBusinessScheduleSettings('tenant-dynamic');

    expect(beforeUpdate).toEqual(
      expect.objectContaining({
        openingTime: '08:00',
        closingTime: '18:00',
        slotIntervalMinutes: 30,
      })
    );

    expect(afterUpdate).toEqual(
      expect.objectContaining({
        openingTime: '09:00',
        closingTime: '21:00',
        slotIntervalMinutes: 20,
        allowWalkins: true,
        autoConfirmAppointments: false,
      })
    );

    expect(mockFindOperationalSettingsByBusinessId).toHaveBeenCalledTimes(2);
  });

  it('mantem isolamento multi-tenant para horarios de atendimento', async () => {
    mockFindOperationalSettingsByBusinessId.mockImplementation(async (businessId: string) => {
      if (businessId === 'tenant-a') {
        return {
          openingTime: '08:00',
          closingTime: '18:00',
          slotIntervalMinutes: 30,
          allowWalkins: false,
          autoConfirmAppointments: true,
          timezone: 'America/Sao_Paulo',
        };
      }

      return {
        openingTime: '10:00',
        closingTime: '22:00',
        slotIntervalMinutes: 60,
        allowWalkins: true,
        autoConfirmAppointments: false,
        timezone: 'America/Sao_Paulo',
      };
    });

    const tenantASettings = await getBusinessScheduleSettings('tenant-a');
    const tenantBSettings = await getBusinessScheduleSettings('tenant-b');

    expect(tenantASettings).toEqual(
      expect.objectContaining({ openingTime: '08:00', closingTime: '18:00', slotIntervalMinutes: 30 })
    );
    expect(tenantBSettings).toEqual(
      expect.objectContaining({ openingTime: '10:00', closingTime: '22:00', slotIntervalMinutes: 60 })
    );
  });
});
