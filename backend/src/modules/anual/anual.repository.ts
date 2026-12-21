import { Prisma, type ContratoAnual as Linha } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { normalizePlan } from '../../config/planPermissions.js';
import { AppError, NotFoundError } from '../../utils/errors.js';
import { direcaoTroca } from '../billing/planChange.rules.js';
import { fimDoPeriodoPago } from '../cortesias/cortesias.rules.js';
import { JANELA_RENOVACAO_DIAS, anualVigente, periodoComprado } from './anual.rules.js';
import type { AlertaAnual, ContratoAnual, EstadoAnterior, NovoContrato, PagamentoConfirmado, RenovacaoAAvisar } from './anual.types.js';

type Tx = Prisma.TransactionClient;

const DIA_MS = 86_400_000;
const PIX_REAPROVEITAVEL_MS = DIA_MS;
/** Tempo para o Asaas responder ao primeiro clique antes de aceitar outro igual. */
const ABERTURA_MS = 30_000;

const mapear = (l: Linha): ContratoAnual => ({
  ...(l as unknown as ContratoAnual),
  valorTabela: Number(l.valorTabela),
  desconto: Number(l.desconto),
  valorTotal: Number(l.valorTotal),
});

/** Trava o negócio: pagamentos e estornos do mesmo negócio passam um de cada vez. */
const travar = async (tx: Tx, businessId: string) => {
  await tx.$queryRaw`SELECT id FROM businesses WHERE id = ${businessId}::uuid FOR UPDATE`;
  const negocio = await tx.business.findUnique({ where: { id: businessId }, include: { cortesiaAtiva: true } });
  if (!negocio) throw new NotFoundError('Negócio');
  return negocio;
};
type Negocio = Awaited<ReturnType<typeof travar>>;

// Em cortesia, o plano e o status da cobrança ficam na linha dela.
const planoDe = (n: Negocio): string => n.cortesiaAtiva?.planoAnterior ?? n.plan;
const statusDe = (n: Negocio): string => n.cortesiaAtiva?.statusAssinaturaAnterior ?? n.subscriptionStatus;
const fimDe = (n: Negocio): Date | null => n.currentPeriodEnd ?? n.subscriptionCurrentPeriodEnd;

const vigente = (n: Negocio, agora: Date): boolean =>
  anualVigente({ ciclo: n.ciclo, current_period_end: fimDe(n), subscription_status: statusDe(n) }, agora);

const gravarNegocio = async (
  tx: Tx,
  n: Negocio,
  { plan, status, ...resto }: Prisma.BusinessUncheckedUpdateInput & { plan?: string; status?: string },
): Promise<void> => {
  if (n.cortesiaId) {
    await tx.cortesia.update({
      where: { id: n.cortesiaId },
      data: {
        ...(plan ? { planoAnterior: plan } : {}),
        ...(status ? { statusAssinaturaAnterior: status } : {}),
        atualizadoEm: new Date(),
      },
    });
  }
  await tx.business.update({
    where: { id: n.id },
    data: {
      ...resto,
      ...(!n.cortesiaId && plan ? { plan } : {}),
      ...(!n.cortesiaId && status ? { subscriptionStatus: status } : {}),
      subscriptionUpdatedAt: new Date(),
    },
  });
};

const fotografar = (n: Negocio): EstadoAnterior => ({
  plan: planoDe(n),
  status: statusDe(n),
  ciclo: n.ciclo,
  inicio: (n.currentPeriodStart ?? n.subscriptionCurrentPeriodStart)?.toISOString() ?? null,
  fim: fimDe(n)?.toISOString() ?? null,
  provider: n.provider,
  paymentMethod: n.paymentMethod,
  subscriptionId: n.providerSubscriptionId,
  providerPaymentId: n.providerPaymentId,
  planoAgendado: n.planoAgendado,
  planoAgendadoEm: n.planoAgendadoEm?.toISOString() ?? null,
  cancelAtPeriodEnd: n.subscriptionCancelAtPeriodEnd,
  lastPaymentDate: n.lastPaymentDate?.toISOString() ?? null,
});

const dataOuNull = (v: string | null): Date | null => (v ? new Date(v) : null);
const COM_PRAZO = ['active', 'trialing', 'pending'];

const statusRestaurado = (e: EstadoAnterior, agora: Date): string => {
  const fim = dataOuNull(e.fim);
  if (!COM_PRAZO.includes(e.status) || (fim && fim > agora) || (!fim && e.provider === 'coupon')) return e.status;
  return e.status === 'trialing' ? 'incomplete' : 'unpaid';
};

/**
 * O estado anterior pode ser o de outra compra que já foi devolvida (as duas pagas por engano, a mais antiga
 * devolvida primeiro): nesse caso vale o que havia antes dela, e o aviso dela está resolvido.
 */
const semOsJaEstornados = async (tx: Tx, c: ContratoAnual, inicial: EstadoAnterior): Promise<EstadoAnterior> => {
  let antes = inicial;
  for (;;) {
    const base = { businessId: c.businessId, status: 'estornado', id: { not: c.id } };
    const devolvido: Linha | null =
      c.finalidade === 'upgrade'
        ? await tx.contratoAnual.findFirst({
            where: { ...base, finalidade: 'upgrade', plano: antes.plan, fim: c.fim, alerta: 'estorno_fora_de_ordem' },
            orderBy: { pagoEm: 'desc' },
          })
        : antes.ciclo === 'anual' && antes.providerPaymentId
          ? await tx.contratoAnual.findFirst({
              where: { ...base, finalidade: { not: 'upgrade' }, providerPaymentId: antes.providerPaymentId },
            })
          : null;
    const anterior = devolvido && mapear(devolvido).estadoAnterior;
    if (!devolvido || !anterior) return antes;
    await tx.contratoAnual.updateMany({
      where: { id: devolvido.id, alerta: 'estorno_fora_de_ordem' },
      data: { alerta: null, alertaEm: null },
    });
    antes = anterior;
  }
};

const mudarAssinaturas = (
  id: string,
  mudar: (e: EstadoAnterior) => EstadoAnterior,
  pendente: (e: EstadoAnterior) => boolean,
): Promise<ContratoAnual> =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM contratos_anuais WHERE id = ${id}::uuid FOR UPDATE`;
    const atual = mapear(await tx.contratoAnual.findUniqueOrThrow({ where: { id } }));
    const estado = mudar(atual.estadoAnterior ?? ({} as EstadoAnterior));
    return mapear(
      await tx.contratoAnual.update({
        where: { id },
        data: { estadoAnterior: estado as unknown as Prisma.InputJsonValue, limpezaPendente: pendente(estado), atualizadoEm: new Date() },
      }),
    );
  });

export const anualRepository = {
  /**
   * Registra o pedido. O mesmo Pix pedido de novo devolve o contrato que já tem cobrança; enquanto a
   * primeira cobrança ainda está sendo aberta no Asaas, recusa.
   */
  async criar(d: NovoContrato): Promise<{ contrato: ContratoAnual; reaproveitado: boolean }> {
    return prisma.$transaction(async (tx) => {
      await travar(tx, d.businessId);
      const agora = Date.now();
      const igual = await tx.contratoAnual.findFirst({
        where: {
          businessId: d.businessId, status: 'aguardando', plano: d.plano, finalidade: d.finalidade, forma: d.forma,
          valorTotal: d.valorTotal, cupom: d.cupom, fim: d.fim ?? null, checkoutId: null,
          criadoEm: { gt: new Date(agora - PIX_REAPROVEITAVEL_MS) },
        },
        orderBy: { criadoEm: 'desc' },
      });
      if (igual?.providerPaymentId) return { contrato: mapear(igual), reaproveitado: true };
      if (d.forma === 'pix' && igual && igual.criadoEm.getTime() > agora - ABERTURA_MS) {
        throw new AppError('Sua cobrança já está sendo aberta. Aguarde alguns segundos.', 409, 'COMPRA_EM_ANDAMENTO');
      }
      return { contrato: mapear(await tx.contratoAnual.create({ data: d })), reaproveitado: false };
    });
  },

  async gravarCheckout(id: string, checkoutId: string): Promise<void> {
    await prisma.contratoAnual.update({ where: { id }, data: { checkoutId, atualizadoEm: new Date() } });
  },

  async gravarCobranca(id: string, providerPaymentId: string): Promise<void> {
    await prisma.contratoAnual.update({ where: { id }, data: { providerPaymentId, atualizadoEm: new Date() } });
  },

  /** Só cancela o que ainda não foi pago. */
  async cancelar(id: string): Promise<boolean> {
    const { count } = await prisma.contratoAnual.updateMany({
      where: { id, status: 'aguardando' },
      data: { status: 'cancelado', atualizadoEm: new Date() },
    });
    return count > 0;
  },

  async doNegocio(businessId: string, id: string): Promise<ContratoAnual | null> {
    const l = await prisma.contratoAnual.findFirst({ where: { id, businessId } });
    return l && mapear(l);
  },

  /** Contrato de um aviso do Asaas, da referência mais forte para a mais fraca. */
  async buscar(p: {
    contratoId: string | null;
    checkoutId: string | null;
    installmentId: string | null;
    paymentId: string | null;
  }): Promise<ContratoAnual | null> {
    const chaves: Prisma.ContratoAnualWhereUniqueInput[] = [
      ...(p.contratoId ? [{ id: p.contratoId }] : []),
      ...(p.checkoutId ? [{ checkoutId: p.checkoutId }] : []),
      ...(p.installmentId ? [{ providerInstallmentId: p.installmentId }] : []),
      ...(p.paymentId ? [{ providerPaymentId: p.paymentId }] : []),
    ];
    for (const where of chaves) {
      const l = await prisma.contratoAnual.findUnique({ where });
      if (l) return mapear(l);
    }
    return null;
  },

  /** Marca como pago e libera o período, uma vez só. null = já estava pago (ou foi estornado). */
  async confirmarPagamento(id: string, pago: PagamentoConfirmado): Promise<ContratoAnual | null> {
    return prisma.$transaction(async (tx) => {
      const dono = await tx.contratoAnual.findUnique({ where: { id }, select: { businessId: true } });
      if (!dono) return null;
      const n = await travar(tx, dono.businessId);
      const { count } = await tx.contratoAnual.updateMany({
        where: { id, status: { in: ['aguardando', 'cancelado'] } },
        data: { status: 'pago', pagoEm: pago.pagoEm, parcelas: pago.parcelas, forma: pago.forma },
      });
      if (count === 0) return null;
      const c = await tx.contratoAnual.findUniqueOrThrow({ where: { id } });

      const agora = new Date();
      const atual = normalizePlan(planoDe(n));
      // Plano menor na fila: é ele que o ano em vigor pagou.
      const naFila = n.planoAgendado && n.planoAgendadoEm ? normalizePlan(n.planoAgendado) : null;
      const novo = normalizePlan(c.plano);
      const comAnual = vigente(n, agora);
      const fimAtual = fimDe(n);
      let alerta: AlertaAnual | null = null;
      let inicio = agora;
      let fim = agora;

      if (c.finalidade === 'upgrade') {
        if (comAnual) fim = fimAtual!;
        // A diferença foi calculada até c.fim: se o ano foi renovado antes de pagar, ela não cobre o novo prazo.
        if (!comAnual || (c.fim && c.fim.getTime() !== fim.getTime())) alerta = 'upgrade_sem_anual';
        else if (direcaoTroca(naFila ?? atual, novo) !== 'upgrade') alerta = 'pagamento_duplicado';
        else if (direcaoTroca(atual, novo) === 'downgrade') {
          // O plano de hoje é maior que o comprado: segue até a data da troca, e o comprado entra na fila.
          await gravarNegocio(tx, n, { desiredPlan: novo, planoAgendado: novo });
        } else await gravarNegocio(tx, n, { plan: novo, desiredPlan: novo, planoAgendado: null, planoAgendadoEm: null });
      } else {
        ({ inicio, fim } = periodoComprado(fimDoPeriodoPago({ status: statusDe(n), fimDoPeriodo: fimAtual }), agora));
        // Renovar só é possível nos últimos 30 dias: com mais que isso pela frente, o ano foi pago duas vezes.
        if (comAnual && inicio.getTime() - agora.getTime() > JANELA_RENOVACAO_DIAS * DIA_MS) alerta = 'pagamento_duplicado';
        const depois = inicio > agora && direcaoTroca(atual, novo) === 'downgrade';
        await gravarNegocio(tx, n, {
          ...(depois ? {} : { plan: novo }),
          status: 'active',
          desiredPlan: novo,
          planoAgendado: depois ? novo : null,
          // Pago duas vezes: o plano menor continua entrando na data do primeiro.
          planoAgendadoEm: depois ? (naFila === novo ? n.planoAgendadoEm : inicio) : null,
          ciclo: 'anual',
          provider: 'asaas',
          paymentMethod: pago.forma,
          providerSubscriptionId: null,
          providerPaymentId: pago.paymentId,
          ...(pago.customerId ? { providerCustomerId: pago.customerId } : {}),
          ...(inicio > agora ? {} : { currentPeriodStart: inicio, subscriptionCurrentPeriodStart: inicio }),
          currentPeriodEnd: fim,
          subscriptionCurrentPeriodEnd: fim,
          subscriptionCancelAtPeriodEnd: false,
          nextDueDate: null,
          lastPaymentDate: pago.pagoEm,
          canceledAt: null,
        });
      }

      if (pago.paymentId) {
        const linha = {
          businessId: c.businessId,
          paymentMethod: pago.forma,
          externalStatus: 'CONFIRMED',
          internalStatus: 'active',
          amount: c.valorTotal,
          paidAt: pago.pagoEm,
          tipo: c.finalidade === 'upgrade' ? 'upgrade' : 'anual',
          plano: c.plano,
          metadata: { contratoId: c.id, parcelas: pago.parcelas },
        };
        await tx.billingPayment.upsert({
          where: { provider_providerPaymentId: { provider: 'asaas', providerPaymentId: pago.paymentId } },
          create: { ...linha, provider: 'asaas', providerPaymentId: pago.paymentId, dueDate: pago.pagoEm },
          update: linha,
        });
      }

      return mapear(
        await tx.contratoAnual.update({
          where: { id },
          data: {
            inicio, fim, alerta,
            alertaEm: alerta ? agora : null,
            providerPaymentId: pago.paymentId,
            providerInstallmentId: pago.installmentId,
            ...(c.finalidade === 'upgrade' && alerta ? {} : { estadoAnterior: fotografar(n) as unknown as Prisma.InputJsonValue }),
            limpezaPendente: c.finalidade !== 'upgrade',
            atualizadoEm: agora,
          },
        }),
      );
    });
  },

  /** Devolução total confirmada pelo Asaas: a conta volta a ser o que era. null = nada a fazer. */
  async estornar(id: string): Promise<ContratoAnual | null> {
    return prisma.$transaction(async (tx) => {
      const dono = await tx.contratoAnual.findUnique({ where: { id }, select: { businessId: true } });
      if (!dono) return null;
      const n = await travar(tx, dono.businessId);
      const contestado = (await tx.contratoAnual.count({ where: { id, status: 'contestado' } })) > 0;
      // Também antes da confirmação: assim, uma confirmação atrasada não libera um ano já devolvido.
      const { count } = await tx.contratoAnual.updateMany({
        where: { id, status: { not: 'estornado' } },
        data: { status: 'estornado', atualizadoEm: new Date() },
      });
      if (count === 0) return null;
      const c = mapear(await tx.contratoAnual.findUniqueOrThrow({ where: { id } }));
      const agora = new Date();

      if (c.providerPaymentId) {
        await tx.billingPayment.updateMany({
          where: { provider: 'asaas', providerPaymentId: c.providerPaymentId },
          data: { internalStatus: 'canceled', externalStatus: 'REFUNDED' },
        });
      }

      const aindaVale =
        n.ciclo === 'anual' &&
        fimDe(n)?.getTime() === c.fim?.getTime() &&
        // Outro upgrade veio por cima: quem está valendo é ele.
        (c.finalidade !== 'upgrade' || [planoDe(n), n.planoAgendado].includes(c.plano));
      let alerta: AlertaAnual | null = null;
      const antes = c.estadoAnterior && aindaVale ? await semOsJaEstornados(tx, c, c.estadoAnterior) : null;
      if (c.estadoAnterior && !antes) alerta = 'estorno_fora_de_ordem';
      else if (antes && c.finalidade === 'upgrade') {
        const em = dataOuNull(antes.planoAgendadoEm);
        const trocou = !!antes.planoAgendado && !!em && em <= agora;
        const plan = trocou ? antes.planoAgendado! : antes.plan;
        // A contestação do upgrade parou a conta inteira: o ano que segue pago volta a valer.
        const religar =
          contestado &&
          statusDe(n) === 'unpaid' &&
          (await tx.contratoAnual.count({
            where: { businessId: c.businessId, status: 'pago', finalidade: { not: 'upgrade' }, fim: { gt: agora } },
          })) > 0;
        await gravarNegocio(tx, n, {
          plan,
          ...(religar ? { status: 'active' } : {}),
          desiredPlan: antes.planoAgendado ?? plan,
          planoAgendado: trocou ? null : antes.planoAgendado,
          planoAgendadoEm: trocou ? null : em,
        });
      } else if (antes) {
        const fim = dataOuNull(antes.fim);
        const inicio = dataOuNull(antes.inicio);
        await gravarNegocio(tx, n, {
          plan: antes.plan,
          status: statusRestaurado(antes, agora),
          desiredPlan: antes.plan,
          ciclo: antes.ciclo,
          provider: antes.provider,
          // A assinatura do cartão já foi removida no Asaas: no Pix, a rotina encerra no fim do prazo.
          paymentMethod: antes.paymentMethod === 'card' ? 'pix' : antes.paymentMethod,
          providerPaymentId: antes.providerPaymentId,
          planoAgendado: antes.planoAgendado,
          planoAgendadoEm: dataOuNull(antes.planoAgendadoEm),
          currentPeriodStart: inicio,
          subscriptionCurrentPeriodStart: inicio,
          currentPeriodEnd: fim,
          subscriptionCurrentPeriodEnd: fim,
          subscriptionCancelAtPeriodEnd: antes.cancelAtPeriodEnd,
          lastPaymentDate: dataOuNull(antes.lastPaymentDate),
        });
      }
      return mapear(
        await tx.contratoAnual.update({ where: { id }, data: { alerta, alertaEm: alerta ? agora : null } }),
      );
    });
  },

  /** Contestação do cartão: a conta entra na carência e o SuperAdmin é avisado. */
  async contestar(id: string): Promise<ContratoAnual | null> {
    return prisma.$transaction(async (tx) => {
      const dono = await tx.contratoAnual.findUnique({ where: { id }, select: { businessId: true } });
      if (!dono) return null;
      const n = await travar(tx, dono.businessId);
      const agora = new Date();
      const { count } = await tx.contratoAnual.updateMany({
        where: { id, status: { in: ['aguardando', 'cancelado', 'pago'] } },
        data: { status: 'contestado', alerta: 'contestacao', alertaEm: agora, atualizadoEm: agora },
      });
      if (count === 0) return null;
      const c = mapear(await tx.contratoAnual.findUniqueOrThrow({ where: { id } }));
      // Ano que já acabou, ou que nunca valeu, não derruba a conta de hoje.
      if (c.estadoAnterior && vigente(n, agora) && c.fim && c.fim > agora) await gravarNegocio(tx, n, { status: 'unpaid' });
      return c;
    });
  },

  /** Contrato que sustenta a assinatura anual de hoje (o de fim mais distante). */
  async vigenteDoNegocio(businessId: string): Promise<ContratoAnual | null> {
    const l = await prisma.contratoAnual.findFirst({
      where: { businessId, status: 'pago', finalidade: { not: 'upgrade' }, fim: { gt: new Date() } },
      orderBy: { fim: 'desc' },
    });
    return l && mapear(l);
  },

  /** Períodos por cobrança, para as faturas. */
  async periodosPorCobranca(businessId: string): Promise<Map<string, { inicio: Date | null; fim: Date | null }>> {
    const linhas = await prisma.contratoAnual.findMany({
      where: { businessId, providerPaymentId: { not: null } },
      select: { providerPaymentId: true, inicio: true, fim: true },
    });
    return new Map(linhas.map((l) => [l.providerPaymentId!, { inicio: l.inicio, fim: l.fim }]));
  },

  /** Contratos que chegaram a ser pagos, do mais novo para o mais antigo. */
  async listarDoNegocio(businessId: string): Promise<ContratoAnual[]> {
    const linhas = await prisma.contratoAnual.findMany({ where: { businessId, pagoEm: { not: null } }, orderBy: { pagoEm: 'desc' } });
    return linhas.map(mapear);
  },

  /** Anuais que acabam em até 30 dias. Quem já renovou (o fim da conta é outro) ou está em cortesia fica de fora. */
  async aAvisar(agora: Date): Promise<RenovacaoAAvisar[]> {
    const linhas = await prisma.contratoAnual.findMany({
      where: {
        status: 'pago',
        finalidade: { not: 'upgrade' },
        fim: { gt: agora, lte: new Date(agora.getTime() + JANELA_RENOVACAO_DIAS * DIA_MS) },
        business: { active: true, ciclo: 'anual', subscriptionStatus: 'active', cortesiaId: null },
      },
      include: {
        business: {
          select: {
            email: true, ownerName: true, plan: true, planoAgendado: true, metadata: true,
            currentPeriodEnd: true, subscriptionCurrentPeriodEnd: true,
          },
        },
      },
      orderBy: { fim: 'asc' },
    });
    return linhas
      .filter((l) => (l.business.currentPeriodEnd ?? l.business.subscriptionCurrentPeriodEnd)?.getTime() === l.fim!.getTime())
      .map((l) => ({
        contratoId: l.id,
        businessId: l.businessId,
        email: l.business.email,
        nome: l.business.ownerName,
        plano: normalizePlan(l.business.planoAgendado ?? l.business.plan),
        metadata: l.business.metadata,
        fim: l.fim!,
        pagoEm: l.pagoEm!,
        aviso30Em: l.aviso30Em,
        aviso7Em: l.aviso7Em,
      }));
  },

  /** false = outra rotina já marcou. */
  async marcarAviso(id: string, janela: 7 | 30): Promise<boolean> {
    const coluna = janela === 7 ? 'aviso7Em' : 'aviso30Em';
    const { count } = await prisma.contratoAnual.updateMany({ where: { id, [coluna]: null }, data: { [coluna]: new Date() } });
    return count > 0;
  },

  async desmarcarAviso(id: string, janela: 7 | 30): Promise<void> {
    await prisma.contratoAnual.update({ where: { id }, data: janela === 7 ? { aviso7Em: null } : { aviso30Em: null } });
  },

  async comLimpezaPendente(): Promise<ContratoAnual[]> {
    const linhas = await prisma.contratoAnual.findMany({ where: { limpezaPendente: true }, orderBy: { pagoEm: 'asc' }, take: 50 });
    return linhas.map(mapear);
  },

  /** Assinatura mensal que apareceu com o ano já pago: fica na fila até sair do Asaas. */
  async agendarRemocao(id: string, subscriptionId: string): Promise<ContratoAnual> {
    return mudarAssinaturas(id, (e) => ({
      ...e,
      assinaturasExtras: [...new Set([...(e.assinaturasExtras ?? []), subscriptionId])],
    }), () => true);
  },

  /** `removidas` são as que saíram do Asaas; outra que tenha entrado na fila enquanto isso continua nela. */
  async concluirLimpeza(id: string, removidas: string[]): Promise<void> {
    const c = await mudarAssinaturas(id, (e) => ({
      ...e,
      assinaturasExtras: (e.assinaturasExtras ?? []).filter((s) => !removidas.includes(s)),
      assinaturasRemovidas: [...new Set([...(e.assinaturasRemovidas ?? []), ...removidas])],
    }), (e) => (e.assinaturasExtras ?? []).length > 0);
    if (!c.limpezaPendente) {
      await prisma.contratoAnual.updateMany({ where: { id, alerta: 'assinatura_mensal_ativa' }, data: { alerta: null, alertaEm: null } });
    }
  },

  async alertar(id: string, alerta: AlertaAnual): Promise<void> {
    // Um aviso atrasado não reabre um contrato que já foi estornado por inteiro.
    await prisma.contratoAnual.updateMany({ where: { id, status: { not: 'estornado' } }, data: { alerta, alertaEm: new Date() } });
  },
};
