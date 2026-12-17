/**
 * messagesUpsertHandler.test.ts — Integration tests for handleMessagesUpsert.
 */

import { vi, describe, it, beforeEach, expect } from 'vitest';

const mockResolveTenant = vi.hoisted(() => vi.fn());
const mockBotProcess = vi.hoisted(() => vi.fn().mockResolvedValue({ ok: true, responseSent: true }));
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn(),
}));

vi.mock('../services/whatsapp/tenant/tenantResolver.js', () => ({
  resolveTenant: mockResolveTenant,
}));

vi.mock('../utils/logger.js', () => ({
  default: mockLogger,
}));

vi.mock('../bot/botOrchestrator.js', () => ({
  process: mockBotProcess,
  initBotOrchestrator: vi.fn(),
}));

vi.mock('../services/whatsapp/whatsappSessionService.js', () => ({
  getSession: vi.fn().mockResolvedValue(null),
  isSessionExpired: vi.fn().mockReturnValue(false),
}));
vi.mock('../services/whatsapp/whatsappMessageService.js', () => ({
  sendWhatsAppMessage: vi.fn().mockResolvedValue(true),
}));
vi.mock('../modules/whatsappAutomacoes/respostas.service.js', () => ({ respostas: { tratar: vi.fn().mockResolvedValue(false) } }));
vi.mock('../modules/whatsappInbox/inbox.recorder.js', () => ({
  inboxRecorder: {
    registrarEntrada: vi.fn().mockResolvedValue(null),
    registrarEco: vi.fn(),
    registrarOptOut: vi.fn(),
    registrarOptIn: vi.fn(),
  },
}));

const { respostas } = await import('../modules/whatsappAutomacoes/respostas.service.js');
const sessaoSvc = await import('../services/whatsapp/whatsappSessionService.js');
const { inboxRecorder } = await import('../modules/whatsappInbox/inbox.recorder.js');
const { handleMessagesUpsert } = await import(
  '../services/whatsapp/handlers/messagesUpsertHandler.js'
);

const INSTANCE = 'italloprofessional_12f46de4';
const BOT_NUMBER = '5583996311811';
const CLIENT_NUMBER = '558396311811';

const mockTenant = (overrides: Record<string, unknown> = {}) => ({
  business: { id: 'business-1', name: 'Negócio Teste', instanceName: INSTANCE },
  connectedNumber: BOT_NUMBER,
  subscriptionStatus: 'active',
  ...overrides,
});

const LID_PAYLOAD = {
  event: 'messages-upsert',
  instance: INSTANCE,
  data: {
    key: {
      remoteJid: '247269873942566@lid',
      fromMe: false,
      id: 'MSG-LID-001',
    },
    message: { conversation: 'Boa tarde' },
    messageType: 'conversation',
    messageTimestamp: 1777917946,
  },
  sender: `${CLIENT_NUMBER}@s.whatsapp.net`,
  destination: BOT_NUMBER,
};

const DIRECT_PAYLOAD = {
  event: 'messages-upsert',
  instance: INSTANCE,
  data: {
    key: {
      remoteJid: `${CLIENT_NUMBER}@s.whatsapp.net`,
      fromMe: false,
      id: 'MSG-DIRECT-001',
    },
    message: { conversation: 'Quero agendar' },
    messageType: 'conversation',
    messageTimestamp: 1777917000,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockResolveTenant.mockResolvedValue(mockTenant());
  mockBotProcess.mockResolvedValue({ ok: true, responseSent: true });
});

describe('handleMessagesUpsert', () => {

  describe('Passo 1 — parse', () => {
    it('returns parse_failed for null payload', async () => {
      const r = await handleMessagesUpsert(null, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'parse_failed' });
    });

    it('returns parse_failed for payload without event', async () => {
      const r = await handleMessagesUpsert({ instance: INSTANCE, data: {} }, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'parse_failed' });
    });
  });

  describe('Passo 2 — fromMe check', () => {
    it('returns from_me when key.fromMe=true', async () => {
      const payload = {
        ...DIRECT_PAYLOAD,
        data: { ...DIRECT_PAYLOAD.data, key: { ...DIRECT_PAYLOAD.data.key, fromMe: true } },
      };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'from_me' });
      // O tenant é resolvido só para gravar o eco na central; o robô não roda.
      expect(mockBotProcess).not.toHaveBeenCalled();
    });
  });

  describe('Passo 3 — author resolution', () => {
    it('returns group when remoteJid is @g.us', async () => {
      const payload = {
        ...DIRECT_PAYLOAD,
        data: { ...DIRECT_PAYLOAD.data, key: { remoteJid: '5511999@g.us', fromMe: false, id: 'x' } },
      };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'group' });
    });

    it('returns unresolved when no phone found', async () => {
      const payload = {
        event: 'messages-upsert',
        instance: INSTANCE,
        data: { key: { remoteJid: '123@lid', fromMe: false, id: 'x' }, message: { conversation: 'hi' } },
      };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'unresolved' });
    });
  });

  describe('Passo 4 — tenant resolution', () => {
    it('returns tenant_not_found when resolveTenant returns null', async () => {
      mockResolveTenant.mockResolvedValue(null);
      const r = await handleMessagesUpsert(DIRECT_PAYLOAD, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'tenant_not_found' });
    });
  });

  describe('Passo 5 — subscription check', () => {
    it.each(['pending', 'canceled', 'past_due', 'unpaid'])(
      'returns subscription_inactive for status "%s"',
      async (status) => {
        mockResolveTenant.mockResolvedValue(mockTenant({ subscriptionStatus: status }));
        const r = await handleMessagesUpsert(DIRECT_PAYLOAD, { instanceName: INSTANCE });
        expect(r).toMatchObject({ ok: false, reason: 'subscription_inactive' });
      },
    );

    it('allows trialing status', async () => {
      mockResolveTenant.mockResolvedValue(mockTenant({ subscriptionStatus: 'trialing' }));
      const r = await handleMessagesUpsert(DIRECT_PAYLOAD, { instanceName: INSTANCE });
      expect(r.reason).not.toBe('subscription_inactive');
    });
  });

  describe('Passo 6 — self-message check (o único no sistema)', () => {
    it('returns self_message when author phone === bot phone (same E.164)', async () => {
      const selfPayload = {
        event: 'messages-upsert',
        instance: INSTANCE,
        data: {
          key: { remoteJid: `${BOT_NUMBER}@s.whatsapp.net`, fromMe: false, id: 'SELF-1' },
          message: { conversation: 'oi' },
        },
      };
      const r = await handleMessagesUpsert(selfPayload, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'self_message' });
      expect(mockBotProcess).not.toHaveBeenCalled();
    });

    it('does NOT block client 558396311811 (12d) when bot is 5583996311811 (13d)', async () => {
      const r = await handleMessagesUpsert(LID_PAYLOAD, { instanceName: INSTANCE });
      expect(r.reason).not.toBe('self_message');
    });

    it('does NOT block author 83996311811 (11d) when bot is 5583996311811 (13d) — same person', async () => {
      const payload = {
        event: 'messages-upsert',
        instance: INSTANCE,
        data: {
          key: { remoteJid: '83996311811@s.whatsapp.net', fromMe: false, id: 'SELF-2' },
          message: { conversation: 'oi' },
        },
      };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'self_message' });
    });
  });

  describe('Passo 7 — deduplication', () => {
    it('returns duplicate on second call with same messageId', async () => {
      const uid = `dedup-test-${Date.now()}`;
      const p = { ...LID_PAYLOAD, data: { ...LID_PAYLOAD.data, key: { ...LID_PAYLOAD.data.key, id: uid } } };
      await handleMessagesUpsert(p, { instanceName: INSTANCE });
      const r = await handleMessagesUpsert(p, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'duplicate' });
    });

    it('processes messages with different messageIds independently', async () => {
      const ts = Date.now();
      const p1 = { ...LID_PAYLOAD, data: { ...LID_PAYLOAD.data, key: { ...LID_PAYLOAD.data.key, id: `uniq-a-${ts}` } } };
      const p2 = { ...LID_PAYLOAD, data: { ...LID_PAYLOAD.data, key: { ...LID_PAYLOAD.data.key, id: `uniq-b-${ts}` } } };
      const r1 = await handleMessagesUpsert(p1, { instanceName: INSTANCE });
      const r2 = await handleMessagesUpsert(p2, { instanceName: INSTANCE });
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
    });
  });

  describe('Passo 8 — texto obrigatório', () => {
    it('returns no_text for audio message (no text content)', async () => {
      const payload = {
        event: 'messages-upsert',
        instance: INSTANCE,
        data: {
          key: { remoteJid: `${CLIENT_NUMBER}@s.whatsapp.net`, fromMe: false, id: 'AUDIO-1' },
          message: { audioMessage: { url: 'https://example.com/audio.ogg' } },
        },
      };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r).toMatchObject({ ok: false, reason: 'no_text' });
    });
  });

  describe('Passo 7b — respostas das automações', () => {
    it('passa atendimento humano e a sessão ativa do robô para as respostas', async () => {
      const atividade = new Date('2026-10-22T12:00:00Z');
      vi.mocked(sessaoSvc.getSession).mockResolvedValueOnce({
        id: 's', phone: CLIENT_NUMBER, businessId: 'business-1', step: 'menu', data: null,
        createdAt: new Date('2026-10-22T11:00:00Z'), updatedAt: atividade,
      });
      vi.mocked(sessaoSvc.isSessionExpired).mockReturnValueOnce(false);
      vi.mocked(inboxRecorder.registrarEntrada).mockResolvedValueOnce({ handler: 'humano' } as never);
      const payload = { ...DIRECT_PAYLOAD, data: { ...DIRECT_PAYLOAD.data, key: { ...DIRECT_PAYLOAD.data.key, id: `resp-${Date.now()}` } } };
      await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(respostas.tratar).toHaveBeenCalledWith(expect.objectContaining({
        atendimentoHumano: true, sessaoRoboDesde: atividade,
      }));
    });

    it('sem sessão ativa: sessaoRoboDesde null', async () => {
      const payload = { ...DIRECT_PAYLOAD, data: { ...DIRECT_PAYLOAD.data, key: { ...DIRECT_PAYLOAD.data.key, id: `resp2-${Date.now()}` } } };
      await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(respostas.tratar).toHaveBeenCalledWith(expect.objectContaining({ atendimentoHumano: false, sessaoRoboDesde: null }));
    });
  });

  describe('Passo 9-10 — fluxo completo (happy path)', () => {
    it('processes @lid payload and calls botOrchestrator', async () => {
      const payload = { ...LID_PAYLOAD, data: { ...LID_PAYLOAD.data, key: { ...LID_PAYLOAD.data.key, id: `happy-lid-${Date.now()}` } } };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r.ok).toBe(true);
      expect(r.reason).toBeNull();
      expect(r.authorPhone).toBe(CLIENT_NUMBER);
      expect(r.text).toBe('Boa tarde');
      expect(r.businessId).toBe('business-1');
      expect(mockBotProcess).toHaveBeenCalledWith(
        expect.objectContaining({
          businessId: 'business-1',
          authorPhone: CLIENT_NUMBER,
          text: 'Boa tarde',
          instanceName: INSTANCE,
        }),
      );
    });

    it('processes direct @s.whatsapp.net payload', async () => {
      const payload = { ...DIRECT_PAYLOAD, data: { ...DIRECT_PAYLOAD.data, key: { ...DIRECT_PAYLOAD.data.key, id: `happy-direct-${Date.now()}` } } };
      const r = await handleMessagesUpsert(payload, { instanceName: INSTANCE });
      expect(r.ok).toBe(true);
      expect(r.authorPhone).toBe(CLIENT_NUMBER);
    });

    it('connectedNumber nunca logado completo (apenas últimos 4)', () => {
      const allLogs = mockLogger.info.mock.calls.flat();
      const fullNumber = BOT_NUMBER;
      allLogs.forEach((arg: unknown) => {
        if (typeof arg === 'object' && arg !== null) {
          expect(JSON.stringify(arg)).not.toContain(fullNumber);
        }
      });
    });
  });

  describe('toque em opção do robô', () => {
    const toque = (titulo: string, rowId: string) => ({
      ...DIRECT_PAYLOAD,
      data: {
        ...DIRECT_PAYLOAD.data,
        key: { ...DIRECT_PAYLOAD.data.key, id: `toque-${titulo}-${rowId}` },
        message: { listResponseMessage: { title: titulo, singleSelectReply: { selectedRowId: rowId } } },
        messageType: 'listResponseMessage',
      },
    });
    const ID = 'ea:abcdef012345:4';

    it('"Sair" do menu é escolha, não descadastro, e não vai para a automação', async () => {
      await handleMessagesUpsert(toque('Sair', ID), { instanceName: INSTANCE });
      expect(inboxRecorder.registrarOptOut).not.toHaveBeenCalled();
      expect(respostas.tratar).not.toHaveBeenCalled();
      expect(mockBotProcess).toHaveBeenCalledWith(expect.objectContaining({ text: 'Sair', opcaoId: ID }));
    });

    it('a central guarda o texto da opção', async () => {
      await handleMessagesUpsert(toque('Corte', ID), { instanceName: INSTANCE });
      expect(inboxRecorder.registrarEntrada).toHaveBeenCalledWith(expect.objectContaining({ texto: 'Corte' }));
    });

    it('botão que não é do robô segue como texto comum', async () => {
      await handleMessagesUpsert(toque('Oi', 'outro-sistema'), { instanceName: INSTANCE });
      expect(respostas.tratar).toHaveBeenCalled();
      expect(mockBotProcess.mock.calls[0]![0]).not.toHaveProperty('opcaoId');
    });
  });
});
