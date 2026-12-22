import { vi, describe, it, expect, beforeEach } from 'vitest';

const mockAsaasClient = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));

const mockAsaasMapper = vi.hoisted(() => ({
  mapAsaasPaymentToPixData: vi.fn(),
}));

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  fatal: vi.fn(),
}));

vi.mock('../integrations/asaas/client.js', () => ({
  asaasClient: mockAsaasClient,
  normalizeAsaasApiKey: (value: unknown) => String(value || '').trim().replace(/^Bearer\s+/i, ''),
  removeEmptyFields: (payload: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(payload).filter(([, value]) => value !== undefined && value !== null && value !== '')
    ),
}));

vi.mock('../integrations/asaas/mapper.js', () => ({
  asaasMapper: mockAsaasMapper,
}));

vi.mock('../utils/logger.js', () => ({
  default: mockLogger,
}));

const { asaasService } = await import('../integrations/asaas/service.js');

const negocio = (extra: Record<string, unknown> = {}) => ({
  id: 'tenant-notif-1', owner_name: 'Ana Souza', whatsapp: '(83) 99999-8888', cpf_cnpj: '52998224725', ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  asaasService.esquecerNotificacoesDesligadas();
});

describe('notificações do Asaas desligadas (taxa de mensageria)', () => {
  it('cliente novo já nasce sem notificações do Asaas', async () => {
    mockAsaasClient.get.mockResolvedValue({ data: [] });
    mockAsaasClient.post.mockResolvedValue({ id: 'cus_novo' });
    await asaasService.createOrGetCustomer({ business: negocio() });
    expect(mockAsaasClient.post).toHaveBeenCalledWith('/customers', expect.objectContaining({ notificationDisabled: true }));
  });

  it('quem pediu notificações explicitamente continua com elas', async () => {
    mockAsaasClient.get.mockResolvedValue({ data: [] });
    mockAsaasClient.post.mockResolvedValue({ id: 'cus_novo' });
    await asaasService.createOrGetCustomer({ business: negocio({ metadata: { asaas: { notificationDisabled: false } } }) });
    expect(mockAsaasClient.post).toHaveBeenCalledWith('/customers', expect.objectContaining({ notificationDisabled: false }));
  });

  it('cliente já salvo tem as notificações desligadas uma vez só', async () => {
    mockAsaasClient.post.mockResolvedValue({ id: 'cus_salvo' });
    const r1 = await asaasService.createOrGetCustomer({ business: negocio({ asaas_customer_id: 'cus_salvo' }) });
    const r2 = await asaasService.createOrGetCustomer({ business: negocio({ asaas_customer_id: 'cus_salvo' }) });
    expect(r1).toEqual({ id: 'cus_salvo' });
    expect(r2).toEqual({ id: 'cus_salvo' });
    const chamadas = mockAsaasClient.post.mock.calls.filter(([caminho]) => caminho === '/customers/cus_salvo');
    expect(chamadas).toEqual([['/customers/cus_salvo', { notificationDisabled: true }]]);
  });

  it('cliente achado pelo CPF também tem as notificações desligadas', async () => {
    mockAsaasClient.get.mockResolvedValue({ data: [{ id: 'cus_cpf', cpfCnpj: '52998224725' }] });
    mockAsaasClient.post.mockResolvedValue({ id: 'cus_cpf' });
    await asaasService.createOrGetCustomer({ business: negocio() });
    expect(mockAsaasClient.post).toHaveBeenCalledWith('/customers/cus_cpf', { notificationDisabled: true });
  });

  it('falha ao desligar não impede a cobrança e tenta de novo na próxima', async () => {
    mockAsaasClient.post.mockRejectedValueOnce(new Error('fora do ar'));
    const r = await asaasService.createOrGetCustomer({ business: negocio({ asaas_customer_id: 'cus_falha' }) });
    expect(r).toEqual({ id: 'cus_falha' });
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ event: 'asaas_notificacoes_nao_desligadas' }), expect.any(String));
    mockAsaasClient.post.mockResolvedValue({ id: 'cus_falha' });
    await asaasService.createOrGetCustomer({ business: negocio({ asaas_customer_id: 'cus_falha' }) });
    expect(mockAsaasClient.post.mock.calls.filter(([c]) => c === '/customers/cus_falha')).toHaveLength(2);
  });

  it('o Pix desliga as notificações do cliente antes de criar a cobrança', async () => {
    mockAsaasClient.post.mockImplementation(async (caminho: string) =>
      caminho === '/payments' ? { id: 'pay_1', status: 'PENDING', value: 5 } : { id: 'cus_pix' });
    await asaasService.createPixCharge({ customerId: 'cus_pix', businessId: 'b1', plan: 'premium', amount: 5 });
    const caminhos = mockAsaasClient.post.mock.calls.map(([c]) => c);
    expect(caminhos.indexOf('/customers/cus_pix')).toBeGreaterThanOrEqual(0);
    expect(caminhos.indexOf('/customers/cus_pix')).toBeLessThan(caminhos.indexOf('/payments'));
  });
});
