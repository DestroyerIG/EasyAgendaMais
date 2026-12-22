import { vi, describe, it, expect, beforeEach } from 'vitest';

const post = vi.hoisted(() => vi.fn());
vi.mock('../integrations/asaas/client.js', () => ({ asaasClient: { post, get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const { asaasService, referenciaAnual } = await import('../integrations/asaas/service.js');

const pedido = {
  businessId: 'n1', contratoId: 'c1', plano: 'profissional' as const, finalidade: 'compra' as const,
  valor: 958.8, parcelasMax: 12, urlRetorno: 'https://app.teste/volta',
};

describe('referência do anual no Asaas', () => {
  // O Asaas recusa externalReference com mais de 100 caracteres (o Salão dava 101; o Equipe, 106).
  const negocio = '6615c083-145a-44ac-8f82-e24d8123f5ad';
  const contrato = 'a02e6956-86d2-4bb0-ac0f-bd4fe26336be';
  it.each(['basico', 'profissional', 'premium'])('%s cabe em 100 caracteres e termina no contrato', (plano) => {
    const ref = referenciaAnual(negocio, plano, contrato);
    expect(ref.length).toBeLessThanOrEqual(100);
    expect(ref).toBe(`business:${negocio}:anual:${contrato}`);
  });
});

describe('checkout anual no Asaas', () => {
  beforeEach(() => post.mockReset());

  it('é avulso ou parcelado, sem assinatura e sem cliente', async () => {
    post.mockResolvedValue({ id: 'chk-1', link: 'https://asaas.test/chk-1' });
    expect(await asaasService.criarCheckoutAnual(pedido)).toEqual({ checkoutId: 'chk-1', url: 'https://asaas.test/chk-1' });
    const [caminho, corpo] = post.mock.calls[0];
    expect(caminho).toBe('/checkouts');
    expect(corpo).toMatchObject({
      billingTypes: ['CREDIT_CARD'],
      chargeTypes: ['DETACHED', 'INSTALLMENT'],
      installment: { maxInstallmentCount: 12 },
      minutesToExpire: 60,
      externalReference: 'business:n1:anual:c1',
      items: [{ name: 'EasyAgenda+ Equipe anual', quantity: 1, value: 958.8 }],
    });
    expect(corpo).not.toHaveProperty('subscription');
    expect(corpo).not.toHaveProperty('customer');
  });

  it('valor que só cabe em 1x vai sem parcelamento', async () => {
    post.mockResolvedValue({ id: 'chk-1', link: 'l' });
    await asaasService.criarCheckoutAnual({ ...pedido, valor: 7, parcelasMax: 1 });
    expect(post.mock.calls[0][1].chargeTypes).toEqual(['DETACHED']);
    expect(post.mock.calls[0][1]).not.toHaveProperty('installment');
  });

  it('sem página de pagamento, dá erro', async () => {
    post.mockResolvedValue({ id: 'chk-1' });
    await expect(asaasService.criarCheckoutAnual(pedido)).rejects.toMatchObject({ code: 'ASAAS_CHECKOUT_ERROR' });
  });
});
