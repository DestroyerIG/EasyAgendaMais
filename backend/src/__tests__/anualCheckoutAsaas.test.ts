import { vi, describe, it, expect, beforeEach } from 'vitest';

const post = vi.hoisted(() => vi.fn());
vi.mock('../integrations/asaas/client.js', () => ({ asaasClient: { post, get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const { asaasService } = await import('../integrations/asaas/service.js');

const pedido = {
  businessId: 'n1', contratoId: 'c1', plano: 'profissional' as const, finalidade: 'compra' as const,
  valor: 958.8, parcelasMax: 12, urlRetorno: 'https://app.teste/volta',
};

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
      externalReference: 'business:n1:plan:profissional:anual:c1',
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
