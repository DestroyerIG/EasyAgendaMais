import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Mesmo banco descartável de anualRepository.test.ts (ver lá como rodar). Só aceita banco local.
const url = process.env.TESTE_ANUAL_DATABASE_URL ?? '';
const local = /^postgres(ql)?:\/\/[^/]*@?(127\.0\.0\.1|localhost):\d+\//.test(url);

vi.mock('../config/prisma.js', async () => {
  const { PrismaClient } = await import('@prisma/client');
  return { prisma: new PrismaClient({ datasources: { db: { url: url || 'postgresql://x@127.0.0.1:1/x' } } }) };
});

const { prisma } = await import('../config/prisma.js');
const { anualRepository } = await import('../modules/anual/anual.repository.js');
const { painelRepository } = await import('../modules/admin/painel.repository.js');
const { inicioDoMes } = await import('../modules/admin/painel.rules.js');
const { indicacoesRepository } = await import('../modules/indicacoes/indicacoes.repository.js');

const DIA = 86_400_000;
const agora = new Date();
const dias = (n: number) => new Date(agora.getTime() + n * DIA);
let id = '';

const comprar = async (extra: Record<string, unknown> = {}) => {
  const { contrato } = await anualRepository.criar({
    businessId: id, plano: 'profissional', finalidade: 'compra', valorTabela: 958.8, desconto: 0, valorTotal: 958.8,
    forma: 'card', cupom: null, indicacao: false, ...extra,
  } as never);
  await anualRepository.confirmarPagamento(contrato.id, {
    paymentId: `pay_${contrato.id}`, installmentId: null, parcelas: 1, forma: 'card', customerId: 'cus_1', pagoEm: agora,
  } as never);
  return contrato.id;
};
const linha = async () => (await painelRepository.linhaNegocio(id))!;

describe.skipIf(!local)('plano anual no painel, no banco', () => {
  beforeEach(async () => {
    id = randomUUID();
    await prisma.business.create({
      data: {
        id, name: 'Studio Bela', ownerName: 'Bela', slug: `painel-${id}`, whatsapp: '5583999990000', email: `${id}@t.com`,
        plan: 'basico', subscriptionStatus: 'trialing', currentPeriodEnd: dias(-1), subscriptionCurrentPeriodEnd: dias(-1),
      } as never,
    });
  });
  afterAll(async () => {
    await prisma.embaixador.deleteMany({ where: { apelido: { startsWith: 'painel-' } } });
    await prisma.business.deleteMany({ where: { slug: { startsWith: 'painel-' } } });
    await prisma.$disconnect();
  });

  it('receita, LTV e mensalidade; o estorno tira tudo', async () => {
    const contrato = await comprar();
    expect(await linha()).toMatchObject({ ciclo: 'anual', receitaAnualMes: 79.9, valorPago: null, jaPagou: true, pagouMesAnterior: false, alertaAnual: null });
    expect(await painelRepository.ltv(id)).toMatchObject({ total: 958.8, ciclos: 1 });
    await anualRepository.estornar(contrato);
    expect(await linha()).toMatchObject({ ciclo: 'mensal', receitaAnualMes: 0 });
    expect(await painelRepository.ltv(id)).toMatchObject({ total: 0, ciclos: 0 });
  });

  it('o mês anterior conta como pago enquanto o contrato o cobria, e o não renovado sai uma vez só', async () => {
    const contrato = await comprar();
    const mes = inicioDoMes(agora).getTime();
    const cobriu = async (inicio: number, fim: number) => {
      await prisma.contratoAnual.update({ where: { id: contrato }, data: { inicio: new Date(inicio), fim: new Date(fim) } });
      return (await linha()).pagouMesAnterior;
    };
    expect(await cobriu(mes - 100 * DIA, mes + 200 * DIA)).toBe(true);
    // Acabou nos últimos dias do mês passado: o bloqueio (depois da carência) cai neste mês.
    expect(await cobriu(mes - 368 * DIA, mes - 3 * DIA)).toBe(true);
    // Acabou e bloqueou no mês passado: já foi contado lá.
    expect(await cobriu(mes - 380 * DIA, mes - 15 * DIA)).toBe(false);
  });

  it('contestado ou cancelado no meio do ano sai da base uma vez só', async () => {
    const contrato = await comprar();
    const mes = inicioDoMes(agora).getTime();
    await prisma.contratoAnual.update({ where: { id: contrato }, data: { inicio: new Date(mes - 150 * DIA), fim: new Date(mes + 215 * DIA) } });
    await anualRepository.contestar(contrato);
    const desde = async (em: number) => {
      await prisma.business.update({ where: { id }, data: { inadimplenteDesde: new Date(em) } });
      return (await linha()).pagouMesAnterior;
    };
    expect((await linha()).statusAssinatura).toBe('unpaid');
    expect(await desde(mes - 90 * DIA)).toBe(false);
    expect(await desde(mes - 2 * DIA)).toBe(true);

    await prisma.contratoAnual.update({ where: { id: contrato }, data: { status: 'pago' } });
    await prisma.business.update({ where: { id }, data: { subscriptionStatus: 'canceled', canceledAt: new Date(mes - 40 * DIA) } });
    expect((await linha()).pagouMesAnterior).toBe(false);
    await prisma.business.update({ where: { id }, data: { canceledAt: new Date(mes + 1000) } });
    expect((await linha()).pagouMesAnterior).toBe(true);
  });

  it('comprou de novo depois de contestar: a receita não dobra', async () => {
    await anualRepository.contestar(await comprar());
    expect((await linha()).receitaAnualMes).toBe(79.9);
    await comprar();
    expect(await linha()).toMatchObject({ statusAssinatura: 'active', receitaAnualMes: 79.9 });
  });

  it('contrato já estornado não recebe alerta atrasado', async () => {
    const contrato = await comprar();
    await anualRepository.estornar(contrato);
    await anualRepository.alertar(contrato, 'estorno_parcial');
    expect((await linha()).alertaAnual).toBeNull();
  });

  it('traz o alerta mais recente e lista os contratos pagos', async () => {
    const contrato = await comprar();
    await anualRepository.alertar(contrato, 'pagamento_duplicado');
    const l = await linha();
    expect(l.alertaAnual).toBe('pagamento_duplicado');
    expect(l.alertaAnualEm).toBeInstanceOf(Date);
    await prisma.contratoAnual.create({ data: { businessId: id, plano: 'premium', finalidade: 'compra', valorTabela: 1, valorTotal: 1, forma: 'pix' } });
    expect((await anualRepository.listarDoNegocio(id)).map((c) => c.id)).toEqual([contrato]);
  });

  it('indicação: o anual conta como primeira mensalidade paga, e o estorno desfaz', async () => {
    const e = await prisma.embaixador.create({
      data: {
        nome: 'Ana', whatsapp: '83999990000', email: 'ana@t.com', cidade: 'Patos', uf: 'PB', perfil: 'influenciador', segmento: 'nail',
        planoDivulgacao: 'x', apelido: `painel-${id.slice(0, 8)}`, aceitouTermosEm: agora, status: 'aprovado',
      },
    });
    await prisma.indicacao.create({ data: { embaixadorId: e.id, businessId: id, origem: 'link' } });
    const contrato = await comprar();
    const primeiro = async () => (await indicacoesRepository.indicadosDe([e.id]))[0]!.primeiro_pagamento_em;
    expect(await primeiro()).not.toBeNull();
    await anualRepository.estornar(contrato);
    expect(await primeiro()).toBeNull();
  });
});
