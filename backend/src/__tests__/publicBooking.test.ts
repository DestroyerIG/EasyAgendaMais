import { describe, it, expect, vi, beforeEach } from 'vitest';
import { publicBookingService } from '../modules/publicBooking/publicBooking.service.js';
import { publicBookingRepository } from '../modules/publicBooking/publicBooking.repository.js';
import { appointmentsPrismaRepository } from '../modules/appointments/appointments.repository.js';
import { getBusinessScheduleSettings, generateAvailableTimeSlots } from '../services/scheduleSettingsService.js';
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js';
import { notificationsService } from '../modules/notifications/notifications.service.js';

vi.mock('../modules/recebimentos/conexao.service.js', () => ({ conexaoService: { formas: vi.fn().mockResolvedValue(['pix']), gatewayAtivo: vi.fn().mockResolvedValue(null), credencial: vi.fn().mockResolvedValue(null), tokenAtivo: vi.fn().mockResolvedValue(null) } }));
vi.mock('../modules/recebimentos/recebimentos.repository.js', () => ({ recebimentosRepository: { cobrancasDaReserva: vi.fn().mockResolvedValue([]) } }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { doNegocio: vi.fn().mockResolvedValue({ tipo: 'ativa' }), limparCache: vi.fn() } }));
vi.mock('../modules/whatsappAutomacoes/gatilhos.service.js', () => ({ automacoesGatilhos: { aoCancelar: vi.fn().mockResolvedValue(0), aoCriarReservaComSinal: vi.fn().mockResolvedValue(false), toleranciaSinal: vi.fn().mockResolvedValue(15), aoFecharComanda: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../modules/publicBooking/publicBooking.repository.js', () => ({
  publicBookingRepository: {
    findBusinessBySlug: vi.fn(),
    findEligibleServices: vi.fn(),
    findProfessionalsForService: vi.fn(),
    findServiceForBusiness: vi.fn(),
    findProfessionalForBusiness: vi.fn(),
    findOrCreateClient: vi.fn(),
    createPendingAppointment: vi.fn(),
    withProfessionalDayLock: vi.fn(),
  },
}));

// Cliente de transação fictício: identifica que as chamadas de dentro do lock
// recebem o `tx` da transação (e não o prisma global).
const TX = { __tx: true };

vi.mock('../modules/appointments/appointments.repository.js', () => ({
  appointmentsPrismaRepository: {
    hasConflict: vi.fn(),
    getBookedRanges: vi.fn(),
    getProfessionalBreak: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../services/scheduleSettingsService.js', () => ({
  getBusinessScheduleSettings: vi.fn(),
  generateAvailableTimeSlots: vi.fn(),
  closesTodayAt: vi.fn().mockReturnValue(null),
}));

vi.mock('../modules/notifications/notifications.service.js', () => ({
  notificationsService: { notify: vi.fn().mockResolvedValue(undefined) },
}));

const BUSINESS = {
  id: 'biz-1',
  name: 'Studio Aurora',
  pixKey: 'studio@aurora.com',
  pixKeyType: 'email',
};

const SERVICE = {
  id: 'srv-1',
  name: 'Corte',
  price: 100,
  durationMinutes: 60,
  depositPercentage: 30,
};

const PROFESSIONAL = { id: 'prof-1' };

const VALID_INPUT = {
  serviceId: 'srv-1',
  professionalId: 'prof-1',
  date: '2099-10-24',
  time: '14:00',
  clientName: 'Mariana',
  clientPhone: '83999990000',
};

const mockHappyPathDependencies = (): void => {
  (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue(BUSINESS);
  (publicBookingRepository.findServiceForBusiness as ReturnType<typeof vi.fn>).mockResolvedValue(SERVICE);
  (publicBookingRepository.findProfessionalForBusiness as ReturnType<typeof vi.fn>).mockResolvedValue(PROFESSIONAL);
  (getBusinessScheduleSettings as ReturnType<typeof vi.fn>).mockResolvedValue({});
  (appointmentsPrismaRepository.getBookedRanges as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (generateAvailableTimeSlots as ReturnType<typeof vi.fn>).mockReturnValue(['14:00', '14:30']);
  (appointmentsPrismaRepository.hasConflict as ReturnType<typeof vi.fn>).mockResolvedValue(false);
  (publicBookingRepository.findOrCreateClient as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'client-1' });
  (publicBookingRepository.withProfessionalDayLock as ReturnType<typeof vi.fn>).mockImplementation(
    async (_professionalId: string, _date: string, fn: (tx: unknown) => Promise<unknown>) => fn(TX)
  );
  (publicBookingRepository.createPendingAppointment as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: 'appt-1',
    client: { name: 'Mariana', phone: '83999990000' },
    service: { name: 'Corte', price: 100 },
  });
};

describe('publicBookingService.getStorefront', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lança NotFoundError quando o slug não existe', async () => {
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    await expect(publicBookingService.getStorefront('inexistente')).rejects.toThrow(NotFoundError);
  });

  it('retorna nome, logo, cor e serviços elegíveis do negócio', async () => {
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'biz-1',
      name: 'Studio Aurora',
      logoUrl: 'https://x/logo.png',
      brandColor: '#FF7A00',
    });
    (publicBookingRepository.findEligibleServices as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'srv-1', name: 'Manutenção', price: 130, durationMinutes: 105, depositPercentage: 30 },
    ]);

    const result = await publicBookingService.getStorefront('studio-aurora');

    expect(result.name).toBe('Studio Aurora');
    expect(result.services).toHaveLength(1);
    expect(result.services[0].depositAmount).toBe(39); // 30% de 130
  });

  it('repassa as fotos da galeria do negócio', async () => {
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'biz-1',
      name: 'Studio Aurora',
      logoUrl: null,
      brandColor: null,
      galleryPhotos: ['https://x/foto-1.jpg', 'https://x/foto-2.jpg'],
    });
    (publicBookingRepository.findEligibleServices as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const result = await publicBookingService.getStorefront('studio-aurora');

    expect(result.galleryPhotos).toEqual(['https://x/foto-1.jpg', 'https://x/foto-2.jpg']);
  });

  it('repassa o endereço do negócio', async () => {
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'biz-1',
      name: 'Studio Aurora',
      logoUrl: null,
      brandColor: null,
      galleryPhotos: [],
      address: 'Rua das Flores, 123 - Centro',
    });
    (publicBookingRepository.findEligibleServices as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const result = await publicBookingService.getStorefront('studio-aurora');

    expect(result.address).toBe('Rua das Flores, 123 - Centro');
  });
});

describe('publicBookingService.createPendingAppointment', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejeita serviço que não pertence ao negócio do slug', async () => {
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'biz-1' });
    (publicBookingRepository.findServiceForBusiness as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    await expect(
      publicBookingService.createPendingAppointment('studio-aurora', {
        serviceId: 'srv-de-outro-negocio',
        professionalId: 'prof-1',
        date: '2099-10-24',
        time: '14:00',
        clientName: 'Mariana',
        clientPhone: '83999990000',
      })
    ).rejects.toThrow(ValidationError);
  });

  it('cria a reserva e retorna os dados da reserva e do sinal', async () => {
    mockHappyPathDependencies();

    const result = await publicBookingService.createPendingAppointment('studio-aurora', VALID_INPUT);

    expect(result).toEqual({
      appointmentId: 'appt-1',
      depositAmount: 30, // 30% de 100
      pixPayload: expect.any(String),
      checkoutUrl: null,
      forma: 'pix',
      automatica: false,
      cartaoIndisponivel: false,
      confirmada: false,
      expiresAt: expect.any(String),
    });
    // A reserva só deve ser criada DEPOIS que o payload Pix foi montado com sucesso —
    // sem isso, uma falha em buildPixPayload deixaria uma reserva "fantasma" segurando
    // o horário por 15min.
    expect(publicBookingRepository.createPendingAppointment).toHaveBeenCalledTimes(1);
    expect(notificationsService.notify).toHaveBeenCalledWith('biz-1', {
      type: 'nova_reserva',
      title: 'Nova reserva online',
      description: 'Mariana · Corte · 24/10/2099 às 14:00',
    });
  });

  it.each([[null], [0]])('serviço sem sinal (%s) já nasce confirmado, sem prazo e sem Pix, mesmo sem chave Pix', async (sinal) => {
    mockHappyPathDependencies();
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue({ ...BUSINESS, pixKey: null, pixKeyType: null });
    (publicBookingRepository.findServiceForBusiness as ReturnType<typeof vi.fn>).mockResolvedValue({ ...SERVICE, depositPercentage: sinal });

    const result = await publicBookingService.createPendingAppointment('studio-aurora', VALID_INPUT);

    expect(result).toEqual({
      appointmentId: 'appt-1', depositAmount: 0, pixPayload: null, checkoutUrl: null,
      forma: 'pix', automatica: false, cartaoIndisponivel: false, confirmada: true, expiresAt: null,
    });
    expect(publicBookingRepository.createPendingAppointment).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'confirmado', expiresAt: null, depositAmount: 0 }), TX,
    );
    expect(appointmentsPrismaRepository.hasConflict).toHaveBeenCalledTimes(1);
  });

  it('serviço sem sinal recusa horário em conflito (409) como o com sinal', async () => {
    mockHappyPathDependencies();
    (publicBookingRepository.findServiceForBusiness as ReturnType<typeof vi.fn>).mockResolvedValue({ ...SERVICE, depositPercentage: null });
    (appointmentsPrismaRepository.hasConflict as ReturnType<typeof vi.fn>).mockResolvedValue(true);

    await expect(publicBookingService.createPendingAppointment('studio-aurora', VALID_INPUT)).rejects.toThrow(ConflictError);
    expect(publicBookingRepository.createPendingAppointment).not.toHaveBeenCalled();
  });

  it('rejeita horário que não está na lista de slots disponíveis (fora do expediente, dia fechado, ou grid incompatível)', async () => {
    mockHappyPathDependencies();
    (generateAvailableTimeSlots as ReturnType<typeof vi.fn>).mockReturnValue(['09:00', '09:30']); // 14:00 não está disponível

    await expect(
      publicBookingService.createPendingAppointment('studio-aurora', VALID_INPUT)
    ).rejects.toThrow(ValidationError);

    expect(publicBookingRepository.createPendingAppointment).not.toHaveBeenCalled();
    expect(appointmentsPrismaRepository.hasConflict).not.toHaveBeenCalled();
  });

  it('rejeita serviço com depositPercentage 0% (repositório filtra com gt:0, tratado aqui como indisponível)', async () => {
    (publicBookingRepository.findBusinessBySlug as ReturnType<typeof vi.fn>).mockResolvedValue(BUSINESS);
    // findServiceForBusiness usa `depositPercentage: { gt: 0 }` no Prisma — um serviço
    // configurado com 0% de sinal nunca é retornado; simulado aqui via null.
    (publicBookingRepository.findServiceForBusiness as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    await expect(
      publicBookingService.createPendingAppointment('studio-aurora', { ...VALID_INPUT, serviceId: 'srv-sinal-zero' })
    ).rejects.toThrow(ValidationError);

    expect(publicBookingRepository.createPendingAppointment).not.toHaveBeenCalled();
  });
});

describe('publicBookingService — corrida entre reservas simultâneas (advisory lock)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('checa conflito e cria a reserva DENTRO do lock do profissional+dia, usando o cliente da transação', async () => {
    mockHappyPathDependencies();
    const calls: string[] = [];
    (publicBookingRepository.withProfessionalDayLock as ReturnType<typeof vi.fn>).mockImplementation(
      async (_p: string, _d: string, fn: (tx: unknown) => Promise<unknown>) => {
        calls.push('lock-acquired');
        const result = await fn(TX);
        calls.push('lock-released');
        return result;
      }
    );
    (appointmentsPrismaRepository.hasConflict as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      calls.push('hasConflict');
      return false;
    });
    (publicBookingRepository.createPendingAppointment as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      calls.push('create');
      return { id: 'appt-1' };
    });

    await publicBookingService.createPendingAppointment('studio-aurora', VALID_INPUT);

    expect(calls).toEqual(['lock-acquired', 'hasConflict', 'create', 'lock-released']);
    expect(publicBookingRepository.withProfessionalDayLock).toHaveBeenCalledWith('prof-1', '2099-10-24', expect.any(Function));
    expect(appointmentsPrismaRepository.hasConflict).toHaveBeenCalledWith({
      businessId: 'biz-1', professionalId: 'prof-1', serviceId: VALID_INPUT.serviceId, date: '2099-10-24', time: '14:00',
    }, TX);
    expect((publicBookingRepository.createPendingAppointment as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe(TX);
  });

  it('a segunda reserva concorrente, ao obter o lock, vê o conflito e recebe 409 sem criar nada', async () => {
    mockHappyPathDependencies();
    (appointmentsPrismaRepository.hasConflict as ReturnType<typeof vi.fn>).mockResolvedValue(true);

    await expect(
      publicBookingService.createPendingAppointment('studio-aurora', VALID_INPUT)
    ).rejects.toBeInstanceOf(ConflictError);

    expect(publicBookingRepository.createPendingAppointment).not.toHaveBeenCalled();
  });
});

describe('publicBookingService — datas passadas', () => {
  beforeEach(() => vi.clearAllMocks());

  it('getAvailability rejeita data anterior a hoje no fuso do negócio', async () => {
    mockHappyPathDependencies();
    (getBusinessScheduleSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ timezone: 'America/Sao_Paulo' });

    await expect(
      publicBookingService.getAvailability('studio-aurora', {
        serviceId: 'srv-1', professionalId: 'prof-1', date: '2020-01-01',
      })
    ).rejects.toThrow(ValidationError);
    expect(appointmentsPrismaRepository.getBookedRanges).not.toHaveBeenCalled();
  });

  it('createPendingAppointment rejeita data anterior a hoje sem criar reserva', async () => {
    mockHappyPathDependencies();

    await expect(
      publicBookingService.createPendingAppointment('studio-aurora', { ...VALID_INPUT, date: '2020-01-01' })
    ).rejects.toThrow('Não é possível agendar em uma data que já passou');
    expect(publicBookingRepository.withProfessionalDayLock).not.toHaveBeenCalled();
    expect(publicBookingRepository.createPendingAppointment).not.toHaveBeenCalled();
  });

  it('usa o fuso do negócio: 23h30 de 31/12 em São Paulo ainda é 31/12 (já 01/01 em UTC)', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2031-01-01T02:30:00Z')); // 23:30 de 31/12/2030 em São Paulo
      mockHappyPathDependencies();
      (getBusinessScheduleSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ timezone: 'America/Sao_Paulo' });

      await expect(
        publicBookingService.getAvailability('studio-aurora', {
          serviceId: 'srv-1', professionalId: 'prof-1', date: '2030-12-31',
        })
      ).resolves.toEqual(['14:00', '14:30']);
    } finally {
      vi.useRealTimers();
    }
  });
});
