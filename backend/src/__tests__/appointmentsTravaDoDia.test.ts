import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Criar e remarcar pelo painel, pelo robô e pelo app da profissional passam pela trava do dia:
 * conferir e gravar acontecem juntos, e a segunda de duas marcações simultâneas é recusada.
 */
const banco = vi.hoisted(() => ({ marcados: [] as Array<{ id: string; time: string; duracao: number }> }));
const DURACAO: Record<string, number> = vi.hoisted(() => ({ corte: 25, completo: 35 }));

vi.mock('../config/prisma.js', () => {
  let fila: Promise<unknown> = Promise.resolve();
  const pausa = () => new Promise((r) => setTimeout(r, 1));
  const db = {
    $executeRaw: vi.fn(),
    service: { findFirst: async ({ where }: { where: { id: string } }) => ({ durationMinutes: DURACAO[where.id] }) },
    appointment: {
      findMany: async ({ where }: { where: { NOT?: { id: string } } }) => {
        await pausa();
        return banco.marcados.filter((m) => m.id !== where.NOT?.id)
          .map((m) => ({ time: new Date(`1970-01-01T${m.time}:00Z`), service: { durationMinutes: m.duracao } }));
      },
      findFirst: async ({ where }: { where: { id: string } }) => registro(where.id),
      create: async ({ data }: { data: { time: Date; serviceId: string } }) => {
        await pausa();
        const id = `a${banco.marcados.length + 1}`;
        banco.marcados.push({ id, time: data.time.toISOString().slice(11, 16), duracao: DURACAO[data.serviceId]! });
        return registro(id);
      },
      update: async ({ where, data }: { where: { id: string }; data: { time?: Date; serviceId?: string } }) => {
        const m = banco.marcados.find((x) => x.id === where.id)!;
        if (data.time) m.time = data.time.toISOString().slice(11, 16);
        if (data.serviceId) m.duracao = DURACAO[data.serviceId]!;
        return registro(where.id);
      },
    },
    client: { findFirst: async () => ({ id: 'c1' }) },
    professional: { findFirst: async () => ({ id: 'p1', available: true }) },
  };
  const registro = (id: string) => {
    const m = banco.marcados.find((x) => x.id === id);
    return m ? {
      id, businessId: 'b1', clientId: 'c1', professionalId: 'p1', serviceId: m.duracao === 25 ? 'corte' : 'completo', status: 'confirmado',
      date: new Date('2030-01-09T00:00:00Z'), time: new Date(`1970-01-01T${m.time}:00Z`),
      client: { name: 'Ana', phone: '55' }, service: { name: 'Corte' }, professional: { name: 'Bia' },
    } : null;
  };
  // As transações rodam uma de cada vez, como com pg_advisory_xact_lock no mesmo dia e profissional.
  return { prisma: { ...db, $transaction: (fn: (tx: unknown) => Promise<unknown>) => {
    const vez = fila.then(() => fn(db));
    fila = vez.catch(() => undefined);
    return vez;
  } } };
});
vi.mock('../modules/whatsappAutomacoes/gatilhos.service.js', () => ({ automacoesGatilhos: {} }));
vi.mock('../modules/clube/clube.service.js', () => ({ clubeService: {} }));
vi.mock('../modules/googleAgenda/googleAgenda.service.js', () => ({ googleAgendaService: { sincronizarSaida: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../modules/recebimentos/recebimentos.repository.js', () => ({ recebimentosRepository: {} }));
vi.mock('../modules/appointments/sinalConfirmado.js', () => ({
  avisarProfissional: vi.fn(), avisarSinalConfirmado: vi.fn(), dataBr: () => '', horaDe: () => '', primeiroNome: () => '',
}));

const { appointmentsService } = await import('../modules/appointments/appointments.service.js');

const marcar = (time: string, serviceId = 'corte') =>
  appointmentsService.create('b1', { clientId: 'c1', professionalId: 'p1', serviceId, date: '2030-01-09', time });

beforeEach(() => { banco.marcados = [{ id: 'a1', time: '15:00', duracao: 35 }]; });

describe('criar', () => {
  it('recusa quem começa no meio de outro atendimento', async () => {
    await expect(marcar('15:05')).rejects.toMatchObject({ statusCode: 409 });
    expect(banco.marcados).toHaveLength(1);
  });

  it('aceita quem começa quando o outro termina', async () => {
    await marcar('15:35');
    expect(banco.marcados).toHaveLength(2);
  });

  it('de duas marcações simultâneas que se cruzam, só uma entra', async () => {
    const r = await Promise.allSettled([marcar('10:00'), marcar('10:15')]);
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(banco.marcados).toHaveLength(2);
  });
});

describe('remarcar', () => {
  beforeEach(() => { banco.marcados.push({ id: 'a2', time: '16:00', duracao: 25 }); });

  it('mudar só a hora também confere o cruzamento', async () => {
    await expect(appointmentsService.update('a2', 'b1', { time: '15:20' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('trocar por um serviço mais longo que invade o próximo é recusado', async () => {
    banco.marcados[0]!.time = '16:25';
    await expect(appointmentsService.update('a2', 'b1', { serviceId: 'completo' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('pode andar poucos minutos sem esbarrar em si mesmo', async () => {
    await appointmentsService.update('a2', 'b1', { time: '16:10' });
    expect(banco.marcados[1]!.time).toBe('16:10');
  });

  it('editar sem mexer no período não é barrado por uma sobreposição antiga', async () => {
    banco.marcados[1]!.time = '15:10';
    await expect(appointmentsService.update('a2', 'b1', { clientId: 'c1', professionalId: 'p1', serviceId: 'corte', date: '2030-01-09', time: '15:10' })).resolves.toBeTruthy();
  });
});
