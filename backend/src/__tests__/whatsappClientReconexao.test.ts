import { vi, describe, it, beforeEach, afterEach, expect } from 'vitest';

const mockHealthCheck = vi.hoisted(() => vi.fn());
const mockGetInstanceStatus = vi.hoisted(() => vi.fn());
const mockGetInstanceMe = vi.hoisted(() => vi.fn());
const mockCreateInstance = vi.hoisted(() => vi.fn());
const mockConnectInstance = vi.hoisted(() => vi.fn());
const mockRestartInstance = vi.hoisted(() => vi.fn());
const mockGetQrCode = vi.hoisted(() => vi.fn());
const mockLogoutInstance = vi.hoisted(() => vi.fn());
const mockDeleteInstance = vi.hoisted(() => vi.fn());
const mockGetEvolutionConfig = vi.hoisted(() => vi.fn());
const mockIsInstanceNotFoundError = vi.hoisted(() => vi.fn());
const mockGetBusinessWhatsAppInstanceContext = vi.hoisted(() => vi.fn());
const mockEnsureBusinessWhatsAppInstanceName = vi.hoisted(() => vi.fn());
const mockNormalizeWhatsAppInstanceName = vi.hoisted(() => vi.fn());

class MockEvolutionApiError extends Error {
  status: number | null;
  code: string;
  constructor(message: string, { status = null, code = 'EVOLUTION_API_ERROR' }: { status?: number | null; code?: string } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

vi.mock('../services/evolutionApiService.js', () => ({
  healthCheck: mockHealthCheck,
  getInstanceStatus: mockGetInstanceStatus,
  getInstanceMe: mockGetInstanceMe,
  createInstance: mockCreateInstance,
  connectInstance: mockConnectInstance,
  restartInstance: mockRestartInstance,
  getQrCode: mockGetQrCode,
  logoutInstance: mockLogoutInstance,
  deleteInstance: mockDeleteInstance,
  sendTextMessage: vi.fn(),
  sendInteractiveMessage: vi.fn(),
  evolutionSuportaBotoes: vi.fn(),
  getEvolutionConfig: mockGetEvolutionConfig,
  EvolutionApiError: MockEvolutionApiError,
  isSessionStateError: vi.fn(() => false),
  getProviderErrorMessage: vi.fn(() => ''),
  isInstanceNotFoundError: mockIsInstanceNotFoundError,
}));

vi.mock('../utils/logger.js', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

vi.mock('../services/whatsapp/whatsappInstanceService.js', () => ({
  ensureBusinessWhatsAppInstanceName: mockEnsureBusinessWhatsAppInstanceName,
  getBusinessWhatsAppInstanceContext: mockGetBusinessWhatsAppInstanceContext,
  normalizeWhatsAppInstanceName: mockNormalizeWhatsAppInstanceName,
}));

const { reconnectWhatsApp, connectWhatsAppComCodigo } = await import('../services/whatsappClient.js');

const QR_BASE64 = 'A'.repeat(120);
const contexto = { businessId: 'tenant-alpha' };
const rapido = { tentativas: 3, esperaMs: 0 };

describe('whatsappClient: reconectar e código de pareamento', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHealthCheck.mockResolvedValue({ ok: true });
    mockGetInstanceMe.mockResolvedValue({});
    mockGetEvolutionConfig.mockImplementation(({ instanceName }: { instanceName?: string } = {}) => ({
      instanceName: instanceName ?? 'tenant-alpha',
      baseURL: 'http://evolution',
    }));
    mockIsInstanceNotFoundError.mockReturnValue(false);
    const negocio = { id: 'tenant-alpha', whatsappInstanceName: 'tenant-alpha' };
    mockGetBusinessWhatsAppInstanceContext.mockResolvedValue(negocio);
    mockEnsureBusinessWhatsAppInstanceName.mockResolvedValue(negocio);
    mockNormalizeWhatsAppInstanceName.mockImplementation((v: unknown) =>
      typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reconectar reinicia a sessão sem apagar a instância e volta conectado', async () => {
    mockRestartInstance.mockResolvedValue({});
    mockGetInstanceStatus
      .mockResolvedValueOnce({ state: 'connecting' })
      .mockResolvedValue({ state: 'open', instance: { number: '5583981204000@s.whatsapp.net' } });

    await expect(reconnectWhatsApp(contexto, rapido)).resolves.toBe('reconectado');
    expect(mockRestartInstance).toHaveBeenCalledWith({ instanceName: 'tenant-alpha' });
    expect(mockDeleteInstance).not.toHaveBeenCalled();
    expect(mockCreateInstance).not.toHaveBeenCalled();
  });

  it('reconectar sem a sessão voltar pede para parear de novo', async () => {
    mockRestartInstance.mockResolvedValue({});
    mockGetInstanceStatus.mockResolvedValue({ state: 'close' });

    await expect(reconnectWhatsApp(contexto, rapido)).resolves.toBe('precisa_parear');
    expect(mockGetInstanceStatus).toHaveBeenCalledTimes(3);
  });

  it('reconectar sem instância na Evolution responde sem_instancia', async () => {
    mockRestartInstance.mockRejectedValue(new MockEvolutionApiError('nao existe', { status: 404 }));
    mockIsInstanceNotFoundError.mockReturnValue(true);

    await expect(reconnectWhatsApp(contexto, rapido)).resolves.toBe('sem_instancia');
  });

  it('reconectar com a Evolution fora do ar responde indisponivel', async () => {
    mockRestartInstance.mockRejectedValue(new MockEvolutionApiError('timeout', { status: 503 }));

    await expect(reconnectWhatsApp(contexto, rapido)).resolves.toBe('indisponivel');
  });

  it('negócio sem instância nem tenta reiniciar', async () => {
    mockGetBusinessWhatsAppInstanceContext.mockResolvedValue({ id: 'tenant-alpha', whatsappInstanceName: null });
    mockNormalizeWhatsAppInstanceName.mockReturnValue(null);

    await expect(reconnectWhatsApp(contexto, rapido)).resolves.toBe('sem_instancia');
    expect(mockRestartInstance).not.toHaveBeenCalled();
  });

  it('conectar com código manda o número à Evolution e devolve o pairingCode', async () => {
    vi.useFakeTimers();
    mockConnectInstance.mockResolvedValue({ pairingCode: 'ABCD1234', code: QR_BASE64, base64: QR_BASE64 });
    mockGetInstanceStatus.mockResolvedValue({ state: 'connecting' });

    const pedido = connectWhatsAppComCodigo(contexto, '5583981204000');
    await vi.runAllTimersAsync();

    await expect(pedido).resolves.toEqual({ ok: true, pairingCode: 'ABCD1234' });
    expect(mockConnectInstance).toHaveBeenCalledWith({ instanceName: 'tenant-alpha', number: '5583981204000' });
  });

  it('sem a Evolution no ar o código não é gerado', async () => {
    mockHealthCheck.mockResolvedValue({ ok: false, error: new Error('fora') });

    await expect(connectWhatsAppComCodigo(contexto, '5583981204000')).resolves.toEqual({ ok: false, pairingCode: null });
    expect(mockConnectInstance).not.toHaveBeenCalled();
  });
});
