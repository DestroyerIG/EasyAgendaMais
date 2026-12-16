import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publicBookingService } from '../modules/publicBooking/publicBooking.service.js';
import { publicBookingRepository } from '../modules/publicBooking/publicBooking.repository.js';
import { appointmentsPrismaRepository } from '../modules/appointments/appointments.repository.js';
import { EntrarListaEsperaSchema } from '../modules/publicBooking/publicBooking.types.js';
import { waitlistService } from '../modules/waitlist/waitlist.service.js';
import { estadoContaService } from '../modules/conta/estadoConta.service.js';

vi.mock('../modules/recebimentos/conexao.service.js', () => ({ conexaoService: {} }));
vi.mock('../modules/recebimentos/recebimentos.repository.js', () => ({ recebimentosRepository: {} }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { doNegocio: vi.fn() } }));
vi.mock('../modules/whatsappAutomacoes/gatilhos.service.js', () => ({ automacoesGatilhos: {} }));
vi.mock('../modules/notifications/notifications.service.js', () => ({ notificationsService: { notify: vi.fn() } }));
vi.mock('../modules/googleAgenda/googleAgenda.service.js', () => ({ googleAgendaService: { bloqueiosDoDia: vi.fn().mockResolvedValue([]) } }));
vi.mock('../modules/waitlist/waitlist.service.js', () => ({ waitlistService: { inscreverCliente: vi.fn() } }));
vi.mock('../modules/publicBooking/publicBooking.repository.js', () => ({
  publicBookingRepository: {
    findBusinessBySlug: vi.fn(), findServiceForBusiness: vi.fn(), findProfessionalForBusiness: vi.fn(),
    findOrCreateClient: vi.fn(), registrarConsentimento: vi.fn(),
  },
}));
vi.mock('../modules/appointments/appointments.repository.js', () => ({
  appointmentsPrismaRepository: { getBookedRanges: vi.fn(), getProfessionalBreak: vi.fn().mockResolvedValue(null) },
}));
vi.mock('../services/scheduleSettingsService.js', async (original) => ({
  ...(await original<typeof import('../services/scheduleSettingsService.js')>()),
  getBusinessScheduleSettings: vi.fn().mockResolvedValue({
    openingTime: '09:00', closingTime: '12:00', slotIntervalMinutes: 60, timezone: 'America/Sao_Paulo',
    diasAbertos: { dom: false, seg: true, ter: true, qua: true, qui: true, sex: true, sab: true },
  }),
}));

const repo = vi.mocked(publicBookingRepository);
const agenda = vi.mocked(appointmentsPrismaRepository);
const QUINTA = '2099-12-17';
const DOMINGO = '2099-12-20';
const pedido = {
  serviceId: 's1', professionalId: 'p1', date: QUINTA, clientName: 'Mariana', clientPhone: '83999990000', period: 'tarde' as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(estadoContaService.doNegocio).mockResolvedValue({ tipo: 'ativa' } as never);
  repo.findBusinessBySlug.mockResolvedValue({ id: 'b1', name: 'Studio' } as never);
  repo.findServiceForBusiness.mockResolvedValue({ id: 's1', name: 'Corte', durationMinutes: 60 } as never);
  repo.findProfessionalForBusiness.mockResolvedValue({ id: 'p1' } as never);
  repo.findOrCreateClient.mockResolvedValue({ id: 'c1' });
  agenda.getBookedRanges.mockResolvedValue([{ start: '09:00', end: '12:00' }] as never);
});

const entrar = (over = {}) => publicBookingService.entrarNaListaDeEspera('studio', { ...pedido, ...over });
const ninguemEntrou = () => {
  expect(repo.findOrCreateClient).not.toHaveBeenCalled();
  expect(waitlistService.inscreverCliente).not.toHaveBeenCalled();
};

describe('entrar na lista de espera pelo link', () => {
  it('dia cheio: inscreve sem gravar consentimento de lembretes', async () => {
    await expect(entrar()).resolves.toEqual({ inscrita: true });
    expect(waitlistService.inscreverCliente).toHaveBeenCalledWith('b1', {
      clientId: 'c1', clientName: 'Mariana', serviceId: 's1', serviceName: 'Corte',
      professionalId: 'p1', desiredDate: QUINTA, period: 'tarde',
    });
    expect(repo.registrarConsentimento).not.toHaveBeenCalled();
  });

  it('com horário livre responde 409', async () => {
    agenda.getBookedRanges.mockResolvedValue([{ start: '09:00', end: '10:00' }] as never);
    await expect(entrar()).rejects.toMatchObject({ statusCode: 409 });
    ninguemEntrou();
  });

  it('dia fechado e data passada respondem 400', async () => {
    await expect(entrar({ date: DOMINGO })).rejects.toMatchObject({ statusCode: 400 });
    await expect(entrar({ date: '2020-01-02' })).rejects.toMatchObject({ statusCode: 400 });
    ninguemEntrou();
  });

  it('agenda pausada responde 409; serviço ou profissional de outro negócio, 400', async () => {
    vi.mocked(estadoContaService.doNegocio).mockResolvedValueOnce({ tipo: 'bloqueada' } as never);
    await expect(entrar()).rejects.toMatchObject({ statusCode: 409 });
    repo.findProfessionalForBusiness.mockResolvedValueOnce(null as never);
    await expect(entrar()).rejects.toMatchObject({ statusCode: 400 });
    repo.findServiceForBusiness.mockResolvedValueOnce(null as never);
    await expect(entrar()).rejects.toMatchObject({ statusCode: 400 });
    ninguemEntrou();
  });

  it('valida o corpo: telefone com DDD e período padrão', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const base = { serviceId: id, professionalId: id, date: QUINTA, clientName: 'Mariana' };
    expect(EntrarListaEsperaSchema.parse({ ...base, clientPhone: '(83) 99999-0000' }).period).toBe('qualquer');
    expect(EntrarListaEsperaSchema.safeParse({ ...base, clientPhone: '((( 9999 )))' }).success).toBe(false);
  });
});
