import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Roda contra um Postgres descartável com as migrações aplicadas:
//   TESTE_ANUAL_DATABASE_URL=postgresql://postgres@127.0.0.1:55471/anual npx vitest run anualRepository
// O banco precisa estar em UTC, como o de produção (ALTER DATABASE anual SET timezone='UTC').
// Só aceita banco local, para nunca tocar em produção. Sem a variável, os testes são pulados.
const url = process.env.TESTE_ANUAL_DATABASE_URL ?? '';
const local = /^postgres(ql)?:\/\/[^/]*@?(127\.0\.0\.1|localhost):\d+\//.test(url);

vi.mock('../config/prisma.js', async () => {
  const { PrismaClient } = await import('@prisma/client');
  return { prisma: new PrismaClient({ datasources: { db: { url: url || 'postgresql://x@127.0.0.1:1/x' } } }) };
});

const { prisma } = await import('../config/prisma.js');
const { anualRepository } = await import('../modules/anual/anual.repository.js');
const { somarUmAno } = await import('../modules/anual/anual.rules.js');

const DIA = 86_400_000;
const agora = new Date();
const dias = (n: number) => new Date(agora.getTime() + n * DIA);
let negocioId = '';

const criarNegocio = async (extra: Record<string, unknown> = {}) => {
  negocioId = randomUUID();
  await prisma.business.create({
    data: {
      id: negocioId, name: 'Studio Bela', ownerName: 'Bela', slug: `bela-${negocioId}`, whatsapp: '5583999990000', email: `${negocioId}@t.com`,
      plan: 'basico', subscriptionStatus: 'trialing', currentPeriodEnd: dias(5), subscriptionCurrentPeriodEnd: dias(5),
      ...extra,
    } as never,
  });
};
const negocio = () => prisma.business.findUniqueOrThrow({ where: { id: negocioId } });
const novo = async (extra: Record<string, unknown> = {}) =>
  (await anualRepository.criar({
    businessId: negocioId, plano: 'profissional', finalidade: 'compra', valorTabela: 958.8, desconto: 0, valorTotal: 958.8,
    forma: 'card', cupom: null, indicacao: false, ...extra,
  } as never)).contrato;
const pagar = (id: string, extra: Record<string, unknown> = {}) =>
  anualRepository.confirmarPagamento(id, {
    paymentId: `pay_${id}`, installmentId: `ins_${id}`, parcelas: 12, forma: 'card', customerId: 'cus_1', pagoEm: agora, ...extra,
  } as never);

describe.skipIf(!local)('contratos anuais no banco', () => {
  beforeEach(() => criarNegocio());
  afterAll(async () => {
    await prisma.business.deleteMany({ where: { slug: { startsWith: 'bela-' } } });
    await prisma.$disconnect();
  });

  it('pagar no teste libera 12 meses a partir do fim do teste, com uma fatura do total', async () => {
    const c = await novo();
    const pago = await pagar(c.id);
    expect(pago).toMatchObject({ status: 'pago', parcelas: 12, limpezaPendente: true, inicio: dias(5), fim: somarUmAno(dias(5)) });
    expect(await negocio()).toMatchObject({
      ciclo: 'anual', plan: 'profissional', subscriptionStatus: 'active', provider: 'asaas', paymentMethod: 'card',
      providerSubscriptionId: null, providerCustomerId: 'cus_1', currentPeriodEnd: somarUmAno(dias(5)),
      subscriptionCurrentPeriodEnd: somarUmAno(dias(5)), subscriptionCancelAtPeriodEnd: false,
    });
    const faturas = await prisma.billingPayment.findMany({ where: { businessId: negocioId } });
    expect(faturas).toHaveLength(1);
    expect(faturas[0]).toMatchObject({ tipo: 'anual', plano: 'profissional', internalStatus: 'active', providerPaymentId: `pay_${c.id}` });
    expect(Number(faturas[0].amount)).toBe(958.8);
    expect(faturas[0].paidAt).toEqual(agora);
  });

  it('12 parcelas ao mesmo tempo liberam o ano uma vez só', async () => {
    const c = await novo();
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => pagar(c.id, { paymentId: `pay_${c.id}_${i}` })));
    expect(r.filter(Boolean)).toHaveLength(1);
    expect((await negocio()).currentPeriodEnd).toEqual(somarUmAno(dias(5)));
    expect(await prisma.billingPayment.count({ where: { businessId: negocioId } })).toBe(1);
  });

  it('dois contratos pagos por engano somam 24 meses e avisam', async () => {
    const [a, b] = [await novo(), await novo()];
    const [ra, rb] = await Promise.all([pagar(a.id), pagar(b.id)]);
    expect((await negocio()).currentPeriodEnd).toEqual(somarUmAno(somarUmAno(dias(5))));
    expect([ra!.alerta, rb!.alerta].filter((x) => x === 'pagamento_duplicado')).toHaveLength(1);
  });

  it('plano menor fica agendado para o início do ano; o atual segue até lá', async () => {
    await criarNegocio({ plan: 'profissional', subscriptionStatus: 'active' });
    await pagar((await novo({ plano: 'basico' })).id);
    expect(await negocio()).toMatchObject({ plan: 'profissional', planoAgendado: 'basico', planoAgendadoEm: dias(5) });
  });

  it('Pix pago depois de cancelado vale; assinatura do cartão guardada para remover', async () => {
    await criarNegocio({ plan: 'basico', subscriptionStatus: 'active', provider: 'asaas', paymentMethod: 'card', providerSubscriptionId: 'sub_1' });
    const c = await novo({ forma: 'pix' });
    expect(await anualRepository.cancelar(c.id)).toBe(true);
    const pago = await pagar(c.id, { forma: 'pix', installmentId: null, parcelas: 1 });
    expect(pago).toMatchObject({ status: 'pago', estadoAnterior: expect.objectContaining({ subscriptionId: 'sub_1', paymentMethod: 'card' }) });
  });

  it('upgrade muda só o plano e mantém a data de fim', async () => {
    await pagar((await novo({ plano: 'basico' })).id);
    const fim = (await negocio()).currentPeriodEnd;
    const up = await pagar((await novo({ finalidade: 'upgrade', valorTabela: 239.34, valorTotal: 239.34 })).id);
    expect(up).toMatchObject({ fim, limpezaPendente: false, alerta: null });
    expect(await negocio()).toMatchObject({ plan: 'profissional', currentPeriodEnd: fim, ciclo: 'anual' });
    expect(await prisma.billingPayment.count({ where: { businessId: negocioId, tipo: 'upgrade' } })).toBe(1);
  });

  it('upgrade pago sem anual valendo não muda o plano e avisa', async () => {
    const up = await pagar((await novo({ finalidade: 'upgrade', valorTotal: 239.34 })).id);
    expect(up!.alerta).toBe('upgrade_sem_anual');
    expect(await negocio()).toMatchObject({ plan: 'basico', ciclo: 'mensal' });
  });

  it('estorno devolve o estado anterior, uma vez só', async () => {
    const c = await novo();
    await pagar(c.id);
    expect(await anualRepository.estornar(c.id)).toMatchObject({ status: 'estornado', alerta: null });
    expect(await negocio()).toMatchObject({ ciclo: 'mensal', plan: 'basico', subscriptionStatus: 'trialing', currentPeriodEnd: dias(5) });
    expect(await prisma.billingPayment.findFirst({ where: { businessId: negocioId } })).toMatchObject({ internalStatus: 'canceled', externalStatus: 'REFUNDED' });
    expect(await anualRepository.estornar(c.id)).toBeNull();
  });

  it('estorno com o prazo anterior vencido pede assinatura, sem religar o cartão removido', async () => {
    await criarNegocio({ subscriptionStatus: 'active', provider: 'asaas', paymentMethod: 'card', providerSubscriptionId: 'sub_1', currentPeriodEnd: dias(-1), subscriptionCurrentPeriodEnd: dias(-1) });
    const c = await novo();
    await pagar(c.id);
    await anualRepository.estornar(c.id);
    expect(await negocio()).toMatchObject({ subscriptionStatus: 'unpaid', paymentMethod: 'pix', providerSubscriptionId: null });
  });

  it('estorno de upgrade devolve só o plano; o de um ano que já foi renovado só avisa', async () => {
    const base = await novo({ plano: 'basico' });
    await pagar(base.id);
    const up = await novo({ finalidade: 'upgrade', valorTotal: 239.34 });
    await pagar(up.id);
    await anualRepository.estornar(up.id);
    expect(await negocio()).toMatchObject({ plan: 'basico', ciclo: 'anual' });

    await pagar((await novo({ plano: 'basico', finalidade: 'renovacao' })).id);
    const fim = (await negocio()).currentPeriodEnd;
    expect(await anualRepository.estornar(base.id)).toMatchObject({ status: 'estornado', alerta: 'estorno_fora_de_ordem' });
    expect((await negocio()).currentPeriodEnd).toEqual(fim);
  });

  it('contestação leva à carência e avisa', async () => {
    const c = await novo();
    await pagar(c.id);
    expect(await anualRepository.contestar(c.id)).toMatchObject({ status: 'contestado', alerta: 'contestacao' });
    const n = await negocio();
    expect(n.subscriptionStatus).toBe('unpaid');
    expect(n.inadimplenteDesde).not.toBeNull();
    expect(await anualRepository.contestar(c.id)).toBeNull();
  });

  it('em cortesia, o plano pago fica guardado para quando ela acabar', async () => {
    const cortesia = await prisma.cortesia.create({
      data: { businessId: negocioId, plano: 'premium', inicio: agora, fim: dias(60), motivo: 'teste', planoAnterior: 'basico', statusAssinaturaAnterior: 'trialing' },
    });
    await prisma.business.update({ where: { id: negocioId }, data: { cortesiaId: cortesia.id, plan: 'premium', subscriptionStatus: 'active' } });
    await pagar((await novo()).id);
    expect(await negocio()).toMatchObject({ plan: 'premium', subscriptionStatus: 'active', ciclo: 'anual' });
    expect(await prisma.cortesia.findUnique({ where: { id: cortesia.id } })).toMatchObject({ planoAnterior: 'profissional', statusAssinaturaAnterior: 'active' });
  });

  it('dois cliques no Pix: o segundo reaproveita, e enquanto o primeiro abre, espera', async () => {
    const pedido = { businessId: negocioId, plano: 'profissional', finalidade: 'compra', valorTabela: 958.8, desconto: 0, valorTotal: 958.8, forma: 'pix', cupom: null, indicacao: false } as never;
    const a = await anualRepository.criar(pedido);
    await expect(anualRepository.criar(pedido)).rejects.toMatchObject({ code: 'COMPRA_EM_ANDAMENTO' });
    await anualRepository.gravarCobranca(a.contrato.id, 'pay_9');
    expect(await anualRepository.criar(pedido)).toMatchObject({ reaproveitado: true, contrato: { id: a.contrato.id, providerPaymentId: 'pay_9' } });
  });

  it('a rotina encerra o anual no cartão vencido e não toca no mensal do cartão', async () => {
    const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
    await criarNegocio({ ciclo: 'anual', subscriptionStatus: 'active', provider: 'asaas', paymentMethod: 'card', currentPeriodEnd: dias(-1) });
    const comAnual = negocioId;
    await criarNegocio({ subscriptionStatus: 'active', provider: 'asaas', paymentMethod: 'card', providerSubscriptionId: 'sub_1', currentPeriodEnd: dias(-1) });
    const { businessIds } = await subscriptionRepository.expireOneTimeSubscriptions();
    expect(businessIds).toContain(comAnual);
    expect(businessIds).not.toContain(negocioId);
    expect((await prisma.business.findUnique({ where: { id: comAnual } }))!.subscriptionStatus).toBe('unpaid');
  });

  it('pagar o mensal depois do anual volta o ciclo', async () => {
    const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
    await criarNegocio({ ciclo: 'anual' });
    await subscriptionRepository.updateSubscriptionState(negocioId, { subscriptionStatus: 'active' });
    expect((await negocio()).ciclo).toBe('anual');
    await subscriptionRepository.updateSubscriptionState(negocioId, { ciclo: 'mensal' });
    expect((await negocio()).ciclo).toBe('mensal');
  });

  it('limpeza concluída some da fila e apaga só o próprio alerta', async () => {
    const c = await novo();
    await pagar(c.id);
    const naFila = async () => (await anualRepository.comLimpezaPendente()).some((x) => x.id === c.id);
    expect(await naFila()).toBe(true);
    await anualRepository.alertar(c.id, 'assinatura_mensal_ativa');
    await anualRepository.concluirLimpeza(c.id, []);
    expect(await naFila()).toBe(false);
    expect((await anualRepository.vigenteDoNegocio(negocioId))).toMatchObject({ id: c.id, alerta: null });
    expect((await anualRepository.periodosPorCobranca(negocioId)).get(`pay_${c.id}`)).toEqual({ inicio: dias(5), fim: somarUmAno(dias(5)) });
  });

  it('upgrade parcelado: a devolução parcial avisa e a total ainda desfaz o plano', async () => {
    await pagar((await novo({ plano: 'basico' })).id);
    const up = await novo({ finalidade: 'upgrade', valorTotal: 239.34 });
    await pagar(up.id);
    await anualRepository.alertar(up.id, 'estorno_parcial');
    expect(await anualRepository.estornar(up.id)).toMatchObject({ status: 'estornado', alerta: null });
    expect(await negocio()).toMatchObject({ plan: 'basico', ciclo: 'anual', subscriptionStatus: 'active' });
  });

  it('upgrade contestado e devolvido: o ano que está pago volta a valer', async () => {
    await pagar((await novo({ plano: 'basico' })).id);
    const up = await novo({ finalidade: 'upgrade', valorTotal: 239.34 });
    await pagar(up.id);
    await anualRepository.contestar(up.id);
    expect((await negocio()).subscriptionStatus).toBe('unpaid');
    await anualRepository.estornar(up.id);
    expect(await negocio()).toMatchObject({ plan: 'basico', subscriptionStatus: 'active' });
  });

  it('dois upgrades devolvidos fora de ordem terminam no plano do ano', async () => {
    await pagar((await novo({ plano: 'basico' })).id);
    const u1 = await novo({ finalidade: 'upgrade', valorTotal: 239.34 });
    await pagar(u1.id);
    const u2 = await novo({ finalidade: 'upgrade', plano: 'premium', valorTotal: 300 });
    await pagar(u2.id);
    expect(await anualRepository.estornar(u1.id)).toMatchObject({ alerta: 'estorno_fora_de_ordem' });
    expect((await negocio()).plan).toBe('premium');
    await anualRepository.estornar(u2.id);
    expect((await negocio()).plan).toBe('basico');
    expect((await anualRepository.doNegocio(negocioId, u1.id))!.alerta).toBeNull();
  });

  it('dois anos pagos por engano e devolvidos, o mais antigo primeiro: não sobra ano nenhum', async () => {
    const [a, b] = [await novo(), await novo()];
    await pagar(a.id);
    await pagar(b.id);
    expect(await anualRepository.estornar(a.id)).toMatchObject({ alerta: 'estorno_fora_de_ordem' });
    await anualRepository.estornar(b.id);
    expect(await negocio()).toMatchObject({ ciclo: 'mensal', plan: 'basico', subscriptionStatus: 'trialing', currentPeriodEnd: dias(5) });
    expect((await anualRepository.doNegocio(negocioId, a.id))!.alerta).toBeNull();
  });

  it('devolução ou contestação antes da confirmação: a confirmação atrasada não libera o ano', async () => {
    const [a, b] = [await novo(), await novo()];
    expect(await anualRepository.estornar(a.id)).toMatchObject({ status: 'estornado', alerta: null });
    expect(await anualRepository.contestar(b.id)).toMatchObject({ status: 'contestado', alerta: 'contestacao' });
    expect(await pagar(a.id)).toBeNull();
    expect(await pagar(b.id)).toBeNull();
    expect(await negocio()).toMatchObject({ ciclo: 'mensal', plan: 'basico', subscriptionStatus: 'trialing' });
  });

  describe('Solo anual comprado com o Equipe ainda correndo', () => {
    beforeEach(async () => {
      await criarNegocio({ plan: 'profissional', subscriptionStatus: 'active' });
      await pagar((await novo({ plano: 'basico' })).id);
    });

    it('voltar para o Equipe tira o Solo da fila; a devolução põe de volta', async () => {
      const up = await novo({ finalidade: 'upgrade', valorTotal: 480 });
      expect(await pagar(up.id)).toMatchObject({ alerta: null });
      expect(await negocio()).toMatchObject({ plan: 'profissional', planoAgendado: null });
      await anualRepository.estornar(up.id);
      expect(await negocio()).toMatchObject({ plan: 'profissional', planoAgendado: 'basico', planoAgendadoEm: dias(5) });
    });

    it('devolvido depois da data da troca, fica no Solo que foi pago', async () => {
      const up = await novo({ finalidade: 'upgrade', plano: 'premium', valorTotal: 900 });
      await prisma.business.update({ where: { id: negocioId }, data: { planoAgendadoEm: dias(-1) } });
      await pagar(up.id);
      await anualRepository.estornar(up.id);
      expect(await negocio()).toMatchObject({ plan: 'basico', planoAgendado: null });
    });
  });

  it('upgrade para um plano abaixo do atual vale na data da troca', async () => {
    await criarNegocio({ plan: 'premium', subscriptionStatus: 'active' });
    await pagar((await novo({ plano: 'basico' })).id);
    await pagar((await novo({ finalidade: 'upgrade', valorTotal: 480 })).id);
    expect(await negocio()).toMatchObject({ plan: 'premium', planoAgendado: 'profissional', planoAgendadoEm: dias(5) });
  });

  it('upgrade calculado para poucos dias não vale no ano renovado depois', async () => {
    await pagar((await novo({ plano: 'basico' })).id);
    const fim = (await negocio()).currentPeriodEnd;
    const up = await novo({ finalidade: 'upgrade', valorTotal: 26, fim });
    await pagar((await novo({ plano: 'basico', finalidade: 'renovacao' })).id);
    expect(await pagar(up.id)).toMatchObject({ alerta: 'upgrade_sem_anual' });
    expect((await negocio()).plan).toBe('basico');
  });

  it('gravação do mensal que perdeu a corrida para o anual é recusada', async () => {
    const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
    await pagar((await novo()).id);
    const antes = await negocio();
    await expect(subscriptionRepository.updateSubscriptionState(negocioId, {
      subscriptionStatus: 'active', currentPeriodEnd: dias(30), providerSubscriptionId: 'sub_velha', seMensal: true,
    })).rejects.toMatchObject({ statusCode: 409, code: 'ANUAL_VIGENTE' });
    await expect(subscriptionRepository.ligarCartaoNoTeste(negocioId, { subscriptionId: 'sub_velha', customerId: null, fimDoTeste: dias(9) }))
      .rejects.toMatchObject({ code: 'ANUAL_VIGENTE' });
    expect(await negocio()).toEqual(antes);
  });

  it('com o ano vencido, a mesma gravação passa', async () => {
    const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
    await criarNegocio({ ciclo: 'anual', subscriptionStatus: 'active', currentPeriodEnd: dias(-1) });
    await subscriptionRepository.updateSubscriptionState(negocioId, { currentPeriodEnd: dias(30), ciclo: 'mensal', seMensal: true });
    expect(await negocio()).toMatchObject({ ciclo: 'mensal', currentPeriodEnd: dias(30) });
  });

  it('quem acha o negócio pela cobrança, assinatura ou cliente também sabe que é anual', async () => {
    const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
    const k = randomUUID();
    await criarNegocio({ ciclo: 'anual', provider: 'asaas', providerPaymentId: `p_${k}`, providerSubscriptionId: `s_${k}`, providerCustomerId: `c_${k}` });
    for (const achado of [
      await subscriptionRepository.findByProviderPaymentId('asaas', `p_${k}`),
      await subscriptionRepository.findByProviderSubscriptionId('asaas', `s_${k}`),
      await subscriptionRepository.findByProviderCustomerId('asaas', `c_${k}`),
    ]) expect(achado).toMatchObject({ id: negocioId, ciclo: 'anual' });
  });

  it('assinatura mensal criada depois entra na fila de remoção até sair', async () => {
    const c = await novo();
    await pagar(c.id);
    await anualRepository.concluirLimpeza(c.id, ['sub_1']);
    const naFila = await anualRepository.agendarRemocao(c.id, 'sub_2');
    expect(naFila).toMatchObject({ limpezaPendente: true, estadoAnterior: { assinaturasExtras: ['sub_2'], assinaturasRemovidas: ['sub_1'] } });
    await anualRepository.agendarRemocao(c.id, 'sub_3');
    await anualRepository.concluirLimpeza(c.id, ['sub_2']);
    expect(await anualRepository.doNegocio(negocioId, c.id)).toMatchObject({
      limpezaPendente: true, estadoAnterior: { plan: 'basico', assinaturasExtras: ['sub_3'], assinaturasRemovidas: ['sub_1', 'sub_2'] },
    });
    await anualRepository.concluirLimpeza(c.id, ['sub_3']);
    expect((await anualRepository.doNegocio(negocioId, c.id))!.limpezaPendente).toBe(false);
  });

  it('lista quem avisar da renovação, e marca uma vez só', async () => {
    const avisar = async () => (await anualRepository.aAvisar(new Date())).filter((l) => l.businessId === negocioId);
    const c = await novo();
    await pagar(c.id);
    expect(await avisar()).toEqual([]);
    const perto = dias(20);
    const aproximar = async () => {
      await prisma.contratoAnual.update({ where: { id: c.id }, data: { fim: perto } });
      await prisma.business.update({ where: { id: negocioId }, data: { currentPeriodEnd: perto, subscriptionCurrentPeriodEnd: perto } });
    };
    await aproximar();
    expect(await avisar()).toEqual([expect.objectContaining({ contratoId: c.id, plano: 'profissional', fim: perto, nome: 'Bela', aviso30Em: null })]);
    const marcas = await Promise.all([anualRepository.marcarAviso(c.id, 30), anualRepository.marcarAviso(c.id, 30)]);
    expect(marcas.filter(Boolean)).toHaveLength(1);
    expect((await avisar())[0]!.aviso30Em).not.toBeNull();
    await anualRepository.desmarcarAviso(c.id, 30);
    expect(await anualRepository.marcarAviso(c.id, 30)).toBe(true);

    // Já renovou: o fim da conta é outro.
    await prisma.business.update({ where: { id: negocioId }, data: { currentPeriodEnd: dias(385) } });
    expect(await avisar()).toEqual([]);
    await aproximar();
    await prisma.business.update({ where: { id: negocioId }, data: { active: false } });
    expect(await avisar()).toEqual([]);
    await prisma.business.update({ where: { id: negocioId }, data: { active: true } });
    const cortesia = await prisma.cortesia.create({
      data: { businessId: negocioId, plano: 'premium', inicio: agora, fim: dias(60), motivo: 'teste', planoAnterior: 'profissional', statusAssinaturaAnterior: 'active' },
    });
    await prisma.business.update({ where: { id: negocioId }, data: { cortesiaId: cortesia.id } });
    expect(await avisar()).toEqual([]);
    await prisma.business.update({ where: { id: negocioId }, data: { cortesiaId: null } });
    expect(await avisar()).toHaveLength(1);
    await anualRepository.contestar(c.id);
    expect(await avisar()).toEqual([]);
  });

  it('acha o contrato pela referência, pelo checkout, pelo parcelamento e pela cobrança', async () => {
    const c = await novo();
    await anualRepository.gravarCheckout(c.id, `chk_${c.id}`);
    await pagar(c.id);
    const achar = (p: Record<string, unknown>) => anualRepository.buscar({ contratoId: null, checkoutId: null, installmentId: null, paymentId: null, ...p } as never);
    for (const p of [{ contratoId: c.id }, { checkoutId: `chk_${c.id}` }, { installmentId: `ins_${c.id}` }, { paymentId: `pay_${c.id}` }]) {
      expect((await achar(p))?.id).toBe(c.id);
    }
    expect(await achar({ checkoutId: 'outro' })).toBeNull();
    expect(await achar({})).toBeNull();
    expect((await anualRepository.doNegocio(randomUUID(), c.id))).toBeNull();
  });
});
