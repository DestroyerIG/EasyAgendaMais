import { prisma } from '../../config/prisma.js';

export interface AgendamentoRotina {
  id: string;
  clientId: string;
  nome: string;
  phone: string;
  servico: string;
  profissional: string;
  hora: string; // HH:MM (relógio do negócio)
  createdAt: Date;
  consentimentoRevogado: boolean;
}

export interface Aniversariante { id: string; nome: string; phone: string; birthDate: Date }

const diaUtc = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

export const rotinasRepository = {
  async negociosComRegraAtiva(regra: string): Promise<string[]> {
    const rows = await prisma.whatsappAutomacao.findMany({ where: { regra, ativa: true }, select: { businessId: true } });
    return rows.map((r) => r.businessId);
  },

  async negocio(businessId: string): Promise<{ nome: string; slug: string | null; endereco: string | null }> {
    const [b, s] = await Promise.all([
      prisma.business.findUnique({ where: { id: businessId }, select: { name: true, slug: true } }),
      prisma.businessSettings.findUnique({ where: { businessId }, select: { address: true } }),
    ]);
    return { nome: b?.name ?? '', slug: b?.slug ?? null, endereco: s?.address?.trim() || null };
  },

  /** Agendamentos `confirmado` do dia: sem confirmação enviada ou sem lembrete enviado. */
  async agendamentosDoDia(businessId: string, ymd: string, pendente: 'confirmacao' | 'lembrete'): Promise<AgendamentoRotina[]> {
    const rows = await prisma.appointment.findMany({
      where: {
        businessId, date: diaUtc(ymd), status: 'confirmado',
        ...(pendente === 'confirmacao' ? { confirmationSentAt: null } : { reminderSent: false }),
      },
      orderBy: { time: 'asc' },
      select: {
        id: true, clientId: true, time: true, createdAt: true,
        client: {
          select: {
            name: true, phone: true,
            consents: {
              where: { kind: 'whatsapp_lembretes' }, orderBy: { grantedAt: 'desc' }, take: 1,
              select: { granted: true, revokedAt: true },
            },
          },
        },
        service: { select: { name: true } },
        professional: { select: { name: true } },
      },
    });
    return rows.map((a) => {
      const c = a.client.consents?.[0];
      return {
        id: a.id, clientId: a.clientId, nome: a.client.name, phone: a.client.phone,
        servico: a.service.name, profissional: a.professional.name,
        hora: a.time.toISOString().slice(11, 16), createdAt: a.createdAt,
        consentimentoRevogado: !!c && (!c.granted || !!c.revokedAt),
      };
    });
  },

  /** Só grava se ainda estiver nulo. */
  async marcarConfirmacaoEnviada(businessId: string, id: string, quando: Date): Promise<boolean> {
    const r = await prisma.appointment.updateMany({
      where: { id, businessId, confirmationSentAt: null }, data: { confirmationSentAt: quando },
    });
    return r.count > 0;
  },

  /** Só grava se ainda não estava marcado (o lembrete na véspera entra na fila uma vez). */
  async marcarLembreteEnviado(businessId: string, id: string): Promise<boolean> {
    const r = await prisma.appointment.updateMany({ where: { id, businessId, reminderSent: false }, data: { reminderSent: true } });
    return r.count > 0;
  },

  /** Clientes ativas que fazem aniversário no dia (filtro de mês/dia no banco); `incluir29Fev` para 28/02 de ano não bissexto. */
  async aniversariantesDoDia(businessId: string, mes: number, dia: number, incluir29Fev: boolean): Promise<Aniversariante[]> {
    const rows = await prisma.$queryRaw<Array<{ id: string; name: string; phone: string; birth_date: Date }>>`
      SELECT id, name, phone, birth_date FROM clients
      WHERE business_id = ${businessId}::uuid AND active = true AND birth_date IS NOT NULL
        -- Importada pela planilha fica quieta até o primeiro agendamento.
        AND (importacao_id IS NULL OR EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = clients.id))
        AND (
          (EXTRACT(MONTH FROM birth_date) = ${mes} AND EXTRACT(DAY FROM birth_date) = ${dia})
          OR (${incluir29Fev} AND EXTRACT(MONTH FROM birth_date) = 2 AND EXTRACT(DAY FROM birth_date) = 29)
        )`;
    return rows.map((c) => ({ id: c.id, nome: c.name, phone: c.phone, birthDate: c.birth_date }));
  },

  /** Clientes (entre os informados) com algum envio da origem criado desde `desde` que não falhou nem foi pulado. */
  async clientesComEnvioDesde(businessId: string, origin: string, desde: Date, clientIds: string[]): Promise<Set<string>> {
    if (!clientIds.length) return new Set();
    const rows = await prisma.whatsappEnvio.findMany({
      where: { businessId, origin, createdAt: { gte: desde }, clientId: { in: clientIds }, status: { notIn: ['falhou', 'pulado'] } },
      select: { clientId: true },
    });
    return new Set(rows.flatMap((r) => (r.clientId ? [r.clientId] : [])));
  },

  async existeLote(businessId: string, batchId: string): Promise<boolean> {
    return (await prisma.whatsappEnvio.count({ where: { businessId, batchId } })) > 0;
  },
};
