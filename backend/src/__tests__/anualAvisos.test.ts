import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({ aAvisar: vi.fn(), marcarAviso: vi.fn(), desmarcarAviso: vi.fn() }));
const email = vi.hoisted(() => ({ sendRenovacaoAnual: vi.fn() }));
const sino = vi.hoisted(() => ({ notify: vi.fn(), jaAvisado: vi.fn() }));

vi.mock('../modules/anual/anual.repository.js', () => ({ anualRepository: repo }));
vi.mock('../modules/anual/anual.webhook.js', () => ({ limparMensal: vi.fn() }));
vi.mock('../services/emailService.js', () => ({ emailService: email }));
vi.mock('../modules/notifications/notifications.service.js', () => ({ notificationsService: sino }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { anualRotina } = await import('../modules/anual/anual.rotina.js');

const AGORA = new Date('2027-12-11T12:00:00.000Z');
const dias = (n: number) => new Date(AGORA.getTime() + n * 86_400_000);
const linha = (extra: Record<string, unknown> = {}) => ({
  contratoId: 'c1', businessId: 'n1', email: 'bela@t.com', nome: 'Bela Souza', plano: 'profissional', metadata: {},
  fim: dias(30), pagoEm: dias(-335), aviso30Em: null, aviso7Em: null, ...extra,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('FRONTEND_URL', 'https://site.test');
  repo.marcarAviso.mockResolvedValue(true);
  repo.desmarcarAviso.mockResolvedValue(undefined);
  sino.jaAvisado.mockResolvedValue(false);
  email.sendRenovacaoAnual.mockResolvedValue({ delivered: true, mode: 'smtp' });
});

describe('avisos de renovação', () => {
  it('30 dias antes: um e-mail e um aviso no sino, com a data e o valor de hoje', async () => {
    repo.aAvisar.mockResolvedValue([linha()]);
    expect(await anualRotina.avisarRenovacoes(AGORA)).toEqual({ enviados: 1 });
    expect(repo.marcarAviso).toHaveBeenCalledWith('c1', 30);
    expect(email.sendRenovacaoAnual).toHaveBeenCalledWith({
      to: 'bela@t.com', nome: 'Bela Souza', plano: 'Equipe', fim: dias(30), dias: 30, valor: 958.8, link: 'https://site.test/dashboard/planos',
    });
    expect(sino.notify).toHaveBeenCalledWith('n1', expect.objectContaining({
      type: 'plano_anual', title: 'Seu plano anual vai até 10/01/2028', link: '/planos', description: expect.stringContaining('R$ 958,80'),
    }));
  });

  it('7 dias antes: o segundo aviso', async () => {
    repo.aAvisar.mockResolvedValue([linha({ fim: dias(7), aviso30Em: dias(-23) })]);
    await anualRotina.avisarRenovacoes(AGORA);
    expect(repo.marcarAviso).toHaveBeenCalledWith('c1', 7);
    expect(email.sendRenovacaoAnual).toHaveBeenCalledWith(expect.objectContaining({ dias: 7 }));
  });

  it('rotina parada: volta com 20 dias e manda só o de 30; com 5, só o de 7', async () => {
    repo.aAvisar.mockResolvedValue([linha({ fim: dias(20) }), linha({ contratoId: 'c2', fim: dias(5) })]);
    expect(await anualRotina.avisarRenovacoes(AGORA)).toEqual({ enviados: 2 });
    expect(repo.marcarAviso.mock.calls).toEqual([['c1', 30], ['c2', 7]]);
  });

  it('já avisado nesta janela: nada', async () => {
    repo.aAvisar.mockResolvedValue([linha({ fim: dias(20), aviso30Em: dias(-1) }), linha({ fim: dias(3), aviso7Em: dias(-1) })]);
    expect(await anualRotina.avisarRenovacoes(AGORA)).toEqual({ enviados: 0 });
    expect(repo.marcarAviso).not.toHaveBeenCalled();
  });

  it('outra rotina marcou primeiro: não envia de novo', async () => {
    repo.aAvisar.mockResolvedValue([linha()]);
    repo.marcarAviso.mockResolvedValue(false);
    expect(await anualRotina.avisarRenovacoes(AGORA)).toEqual({ enviados: 0 });
    expect(email.sendRenovacaoAnual).not.toHaveBeenCalled();
    expect(sino.notify).not.toHaveBeenCalled();
  });

  it('falha no e-mail: tenta no dia seguinte, sem repetir o sino, e segue para as outras', async () => {
    repo.aAvisar.mockResolvedValue([linha(), linha({ contratoId: 'c2', businessId: 'n2' })]);
    email.sendRenovacaoAnual.mockRejectedValueOnce(new Error('fora do ar'));
    expect(await anualRotina.avisarRenovacoes(AGORA)).toEqual({ enviados: 1 });
    expect(repo.desmarcarAviso).toHaveBeenCalledWith('c1', 30);
    expect(sino.notify).toHaveBeenCalledTimes(2);

    sino.notify.mockClear();
    sino.jaAvisado.mockResolvedValue(true);
    repo.aAvisar.mockResolvedValue([linha()]);
    await anualRotina.avisarRenovacoes(AGORA);
    expect(sino.jaAvisado).toHaveBeenCalledWith('n1', 'plano_anual', 'Seu plano anual vai até 10/01/2028', dias(-335));
    expect(sino.notify).not.toHaveBeenCalled();
  });

  it('e-mail não configurado conta como não enviado', async () => {
    repo.aAvisar.mockResolvedValue([linha()]);
    email.sendRenovacaoAnual.mockResolvedValue({ delivered: false, mode: 'log' });
    expect(await anualRotina.avisarRenovacoes(AGORA)).toEqual({ enviados: 0 });
    expect(repo.desmarcarAviso).toHaveBeenCalledWith('c1', 30);
  });

  it('Salão usa o valor combinado; sem ele, avisa sem valor', async () => {
    repo.aAvisar.mockResolvedValue([linha({ plano: 'premium', metadata: { valorAnualCombinado: 1999 } }), linha({ contratoId: 'c2', plano: 'premium' })]);
    await anualRotina.avisarRenovacoes(AGORA);
    expect(email.sendRenovacaoAnual.mock.calls.map((c) => c[0].valor)).toEqual([1999, null]);
  });
});
