/** Conversa inteira por toques em botões e listas, com a sessão guardada em memória como no banco. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Sessao = { id: string; phone: string; businessId: string; step: string; data: unknown; createdAt: Date; updatedAt: Date };
const banco = vi.hoisted(() => ({ sessao: null as unknown, proximoId: 1, expirada: false }));
const mockEnviar = vi.hoisted(() => vi.fn());
const mockMenu = vi.hoisted(() => vi.fn());
const mockHorarios = vi.hoisted(() => vi.fn());
const mockCriar = vi.hoisted(() => vi.fn());
const mockEstado = vi.hoisted(() => vi.fn());
const mockCancelarSinal = vi.hoisted(() => vi.fn());

vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([]),
    business: { findFirst: vi.fn().mockResolvedValue({ name: 'Studio', instagramHandle: null }) },
    client: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    service: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn() },
    professional: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn() },
    appointment: { updateMany: vi.fn() },
  },
}));
vi.mock('../services/whatsapp/whatsappSessionService.js', () => {
  const json = (v: unknown) => JSON.parse(JSON.stringify(v ?? null));
  return {
    getSession: vi.fn(async () => (banco.sessao ? { ...(banco.sessao as object) } : null)),
    isSessionExpired: vi.fn(() => banco.expirada),
    createSession: vi.fn(async (phone: string, businessId: string) => {
      banco.sessao = { id: `s${banco.proximoId++}`, phone, businessId, step: 'menu', data: null, createdAt: new Date(), updatedAt: new Date() };
      banco.expirada = false;
    }),
    updateSession: vi.fn(async (_p: string, _b: string, step: string, data: unknown) => {
      if (banco.sessao) banco.sessao = { ...(banco.sessao as object), step, data: json(data) };
    }),
    deleteSession: vi.fn(async () => { banco.sessao = null; }),
  };
});
vi.mock('../services/whatsapp/whatsappMessageService.js', async (original) => ({
  ...(await original<typeof import('../services/whatsapp/whatsappMessageService.js')>()),
  sendWhatsAppMessage: mockEnviar,
}));
vi.mock('../services/whatsappClient.js', () => ({
  getWhatsAppStatus: vi.fn(() => ({})), getWhatsAppStatusByInstance: vi.fn(() => ({})), getConnectedNumberCached: vi.fn(() => null),
  sendWhatsAppText: vi.fn(),
}));
vi.mock('../services/whatsapp/whatsappConfigService.js', async () => {
  const { DEFAULT_BOT_CONFIG } = await import('../services/whatsapp/whatsappConstants.js');
  return { getBotConfig: vi.fn(async () => DEFAULT_BOT_CONFIG), getMenuOptions: mockMenu };
});
vi.mock('../services/scheduleSettingsService.js', () => ({
  getBusinessScheduleSettings: vi.fn().mockResolvedValue({ openingTime: '08:00', closingTime: '18:00', slotIntervalMinutes: 30, timezone: 'America/Sao_Paulo' }),
  isWithinBusinessHours: vi.fn(() => true), isBusinessOpenOnDate: vi.fn(() => true),
  generateAvailableTimeSlots: mockHorarios, formatBusinessHoursRange: vi.fn(() => '08:00 às 18:00'),
}));
vi.mock('../services/appointmentService.js', () => ({ appointmentService: { create: mockCriar, update: vi.fn() } }));
vi.mock('../modules/appointments/appointments.repository.js', () => ({
  appointmentsPrismaRepository: {
    getBookedRanges: vi.fn().mockResolvedValue([]), getProfessionalBreak: vi.fn().mockResolvedValue(null), hasConflict: vi.fn().mockResolvedValue(false),
  },
}));
vi.mock('../modules/googleAgenda/googleAgenda.service.js', () => ({ googleAgendaService: { bloqueiosDoDia: vi.fn().mockResolvedValue([]) } }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { doNegocio: mockEstado } }));
vi.mock('../modules/waitlist/waitlist.service.js', () => ({ waitlistService: { inscreverCliente: vi.fn() } }));
vi.mock('../modules/whatsappInbox/inbox.recorder.js', () => ({ inboxRecorder: { pedirAtendimentoHumano: vi.fn() } }));
vi.mock('../modules/whatsappAutomacoes/gatilhos.service.js', () => ({ automacoesGatilhos: { aoCancelar: vi.fn() } }));
vi.mock('../modules/recebimentos/recebimentos.repository.js', () => ({ recebimentosRepository: { lembrarDevolucaoAoCancelar: vi.fn() } }));
vi.mock('../services/whatsapp/whatsappSinalService.js', () => ({
  reservarComSinalSeAtivo: vi.fn().mockResolvedValue(null), enviarPedidoDoSinal: vi.fn(), simularPedidoDoSinal: vi.fn().mockResolvedValue(null),
  reservaEmEspera: vi.fn().mockResolvedValue({ expiresAt: new Date(Date.now() + 600_000) }), cancelarEsperaDoSinal: mockCancelarSinal,
  minutosRestantes: vi.fn(() => 10),
}));

const { handleIncomingMessage } = await import('../services/whatsapp/whatsappFlowService.js');
const { prisma } = await import('../config/prisma.js');
const { AVISO_TOQUE_ANTIGO } = await import('../services/whatsapp/whatsappOpcoes.js');

const FONE = '5583999999999';
const NEGOCIO = 'negocio-1';
const AGORA = new Date('2026-12-17T12:00:00-03:00');

const receber = (texto: string, extra: Record<string, unknown> = {}) =>
  handleIncomingMessage(FONE, texto, { businessId: NEGOCIO, now: AGORA, ...extra });

interface Envio { texto: string; rota?: string; opcoes: Array<{ titulo: string; id: string }> }
const envios = (): Envio[] => mockEnviar.mock.calls.map(([, texto, ctx]) => {
  const i = ctx.interativo;
  const linhas = i?.rota === 'sendList'
    ? i.corpo.sections.flatMap((s: { rows: Array<{ title: string; rowId: string }> }) => s.rows.map((r) => ({ titulo: r.title, id: r.rowId })))
    : (i?.corpo.buttons ?? []).map((b: { displayText: string; id: string }) => ({ titulo: b.displayText, id: b.id }));
  return { texto, rota: i?.rota, opcoes: linhas };
});
const ultimo = (): Envio => envios().at(-1)!;
const idDe = (envio: Envio, titulo: string): string => {
  const achada = envio.opcoes.find((o) => o.titulo.includes(titulo));
  if (!achada) throw new Error(`sem opção "${titulo}" em ${JSON.stringify(envio)}`);
  return achada.id;
};
const tocar = (id: string, titulo = 'qualquer') => receber(titulo, { opcaoId: id });
const etapa = () => (banco.sessao as Sessao | null)?.step ?? null;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('WHATSAPP_BOTOES_BUSINESS_IDS', NEGOCIO);
  Object.assign(banco, { sessao: null, expirada: false });
  mockEnviar.mockResolvedValue(true);
  mockEstado.mockResolvedValue({ tipo: 'ativa' });
  mockCriar.mockResolvedValue({ id: 'a1', status: 'confirmado' });
  mockHorarios.mockReturnValue(['09:00', '14:00']);
  mockMenu.mockResolvedValue(['schedule', 'view_services', 'manage', 'end_session'].map((handler, i) => ({
    id: handler, option_order: i, handler, active: true, emoji: '', type: 'system', response_message: null,
    label: ({ schedule: 'Agendar', view_services: 'Serviços', manage: 'Meus agendamentos', end_session: 'Sair' } as Record<string, string>)[handler],
  })));
  vi.mocked(prisma.client.findFirst).mockResolvedValue({ id: 'c1', name: 'Ana Lima' } as never);
  vi.mocked(prisma.service.findMany).mockResolvedValue([
    { id: 'sv1', name: 'Corte', price: 50, durationMinutes: 30 }, { id: 'sv2', name: 'Barba', price: 30, durationMinutes: 20 },
  ] as never);
  vi.mocked(prisma.professional.findMany).mockResolvedValue([{ id: 'p1', name: 'Bia' }] as never);
});
afterEach(() => vi.unstubAllEnvs());

describe('robô com botões', () => {
  it('agenda do início ao fim só por toques', async () => {
    await receber('oi');
    for (const titulo of ['Agendar', 'Barba', 'Bia']) await tocar(idDe(ultimo(), titulo));
    expect(etapa()).toBe('choose_date');
    expect(ultimo().opcoes).toHaveLength(8);
    await tocar(ultimo().opcoes[0]!.id);
    expect(ultimo().rota).toBe('sendList');
    await tocar(idDe(ultimo(), '14:00'));

    expect(mockCriar).toHaveBeenCalledWith(NEGOCIO, expect.objectContaining({ serviceId: 'sv2', professionalId: 'p1', time: '14:00' }), expect.anything());
    expect(etapa()).toBeNull();
  });

  it('digitar o número continua funcionando', async () => {
    await receber('oi');
    await receber('1');
    expect(etapa()).toBe('choose_service');
    await receber('2');
    expect((banco.sessao as Sessao).data).toMatchObject({ serviceId: 'sv2' });
  });

  it('o texto numerado vai junto como reserva', async () => {
    await receber('oi');
    expect(ultimo().texto).toContain('*1* • *Agendar*');
  });

  it('ver serviços manda botões e o de agendar segue para o serviço', async () => {
    await receber('oi');
    await tocar(idDe(ultimo(), 'Serviços'));
    expect(ultimo()).toMatchObject({ rota: 'sendButtons' });
    await tocar(idDe(ultimo(), 'Agendar horário'));
    expect(etapa()).toBe('choose_service');
  });

  it('dia cheio oferece a lista de espera em botões; "Outra data" volta às datas', async () => {
    await receber('oi');
    for (const titulo of ['Agendar', 'Corte', 'Bia']) await tocar(idDe(ultimo(), titulo));
    mockHorarios.mockReturnValueOnce([]).mockReturnValueOnce(['09:00']);
    await tocar(ultimo().opcoes[0]!.id);
    expect(etapa()).toBe('waitlist_offer');
    expect(ultimo().opcoes).toHaveLength(3);
    await tocar(idDe(ultimo(), 'Outra data'));
    expect(etapa()).toBe('choose_date');
  });

  it('remarcar ou cancelar sai em três botões', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ id: 'a9', date: new Date(2026, 11, 20), time: '10:00', service_id: 'sv1', professional_id: 'p1' }]);
    await receber('oi');
    await tocar(idDe(ultimo(), 'Meus agendamentos'));
    expect(ultimo().opcoes.map((o) => o.titulo)).toEqual(['🔄 Remarcar', '❌ Cancelar', '↩️ Voltar ao menu']);
    await tocar(idDe(ultimo(), 'Remarcar'));
    expect(etapa()).toBe('choose_date');
    expect(ultimo().rota).toBe('sendList');
  });

  it('"Voltar ao menu" reabre o menu clicável', async () => {
    await receber('oi');
    await tocar(idDe(ultimo(), 'Agendar'));
    await tocar(idDe(ultimo(), 'Voltar'));
    expect(etapa()).toBe('menu');
    expect(ultimo().rota).toBe('sendList');
  });
});

describe('toque em mensagem antiga', () => {
  it('repete a pergunta atual e não escolhe nada', async () => {
    await receber('oi');
    const menu = ultimo();
    await tocar(idDe(menu, 'Agendar'));
    await tocar(idDe(menu, 'Serviços'));
    expect(etapa()).toBe('choose_service');
    expect(ultimo().texto).toContain(AVISO_TOQUE_ANTIGO);
    expect(ultimo().texto).toContain('Corte');
    expect(ultimo().rota).toBe('sendList');
    // A pergunta repetida continua valendo.
    await tocar(idDe(ultimo(), 'Corte'));
    expect(etapa()).toBe('choose_professional');
  });

  it('horário de outro dia não agenda', async () => {
    await receber('oi');
    for (const titulo of ['Agendar', 'Corte', 'Bia']) await tocar(idDe(ultimo(), titulo));
    await tocar(ultimo().opcoes[0]!.id);
    const doPrimeiroDia = idDe(ultimo(), '14:00');
    await receber('menu');
    for (const titulo of ['Agendar', 'Corte', 'Bia']) await tocar(idDe(ultimo(), titulo));
    await tocar(ultimo().opcoes[1]!.id);
    await tocar(doPrimeiroDia);
    expect(mockCriar).not.toHaveBeenCalled();
    expect(etapa()).toBe('choose_time');
  });

  it('não vira nome da cliente', async () => {
    vi.mocked(prisma.client.findFirst).mockResolvedValue(null);
    await receber('oi');
    const menu = ultimo();
    await tocar(idDe(menu, 'Agendar'));
    expect(etapa()).toBe('ask_name');
    await tocar(idDe(menu, 'Meus agendamentos'), 'Meus agendamentos');
    expect(prisma.client.create).not.toHaveBeenCalled();
    expect(etapa()).toBe('ask_name');
    expect(ultimo().texto).toContain(AVISO_TOQUE_ANTIGO);
  });

  it('"Voltar ao menu" antigo não cancela a pré-reserva do sinal', async () => {
    await receber('oi');
    await tocar(idDe(ultimo(), 'Agendar'));
    const voltar = idDe(ultimo(), 'Voltar');
    banco.sessao = { ...(banco.sessao as Sessao), step: 'awaiting_deposit', data: { appointmentId: 'a1' } };
    await tocar(voltar);
    expect(mockCancelarSinal).not.toHaveBeenCalled();
    expect(etapa()).toBe('awaiting_deposit');
    expect(ultimo().texto).toContain(AVISO_TOQUE_ANTIGO);
    expect(ultimo().texto).toContain('aguardando o pagamento do sinal');
  });

  it.each([['encerrada', false], ['expirada', true]])('conversa %s: avisa e reabre o menu', async (_nome, expirada) => {
    await receber('oi');
    const id = idDe(ultimo(), 'Agendar');
    if (expirada) banco.expirada = true; else banco.sessao = null;
    await tocar(id, 'Agendar');
    expect(etapa()).toBe('menu');
    expect(ultimo().texto).toContain(AVISO_TOQUE_ANTIGO);
    expect(ultimo().rota).toBe('sendList');
  });

  it('agenda pausada responde com a frase de pausa', async () => {
    await receber('oi');
    const id = idDe(ultimo(), 'Agendar');
    banco.sessao = null;
    mockEstado.mockResolvedValue({ tipo: 'pausada' });
    await tocar(id);
    expect(ultimo().texto).toContain('agenda online está pausada');
    expect(etapa()).toBeNull();
  });
});

describe('quando os botões não entram', () => {
  it('negócio fora da variável recebe só texto, sem leitura extra da sessão', async () => {
    vi.stubEnv('WHATSAPP_BOTOES_BUSINESS_IDS', 'outro');
    await receber('oi');
    expect(ultimo().rota).toBeUndefined();
    expect(ultimo().texto).toContain('*1* • *Agendar*');
  });

  it('simulador continua em texto', async () => {
    await receber('oi', { simulationMode: true });
    expect(ultimo().rota).toBeUndefined();
  });

  it('opções demais vão em texto e o número digitado vale', async () => {
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    mockHorarios.mockReturnValue(Array.from({ length: 49 }, (_, i) => hhmm(8 * 60 + i * 5)));
    await receber('oi');
    for (const titulo of ['Agendar', 'Corte', 'Bia']) await tocar(idDe(ultimo(), titulo));
    await tocar(ultimo().opcoes[0]!.id);
    expect(ultimo().rota).toBeUndefined();
    await receber('49');
    expect(mockCriar).toHaveBeenCalledWith(NEGOCIO, expect.objectContaining({ time: '12:00' }), expect.anything());
  });
});
