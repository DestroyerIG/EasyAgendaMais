import { vi, describe, it, expect, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({
  ativas: vi.fn(), semCortesia: vi.fn(), manter: vi.fn(), tolerar: vi.fn(),
  conquistasSemAviso: vi.fn(), faltasSemAviso: vi.fn(), terminosSemAviso: vi.fn(), marcarAviso: vi.fn(),
}));
const indicacoes = vi.hoisted(() => ({ ativosDe: vi.fn() }));
const cortesias = vi.hoisted(() => ({ conceder: vi.fn(), vencerExpiradas: vi.fn() }));
const billing = vi.hoisted(() => ({ moverCobrancaRecorrente: vi.fn() }));
const email = vi.hoisted(() => ({ sendGratuidadeAtiva: vi.fn(), sendGratuidadeRepor: vi.fn(), sendGratuidadeTerminou: vi.fn() }));
const audit = vi.hoisted(() => ({ logAdminAction: vi.fn() }));
const estado = vi.hoisted(() => ({ invalidar: vi.fn() }));

vi.mock('../modules/cortesias/gratuidade.repository.js', () => ({ gratuidadeRepository: repo }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: indicacoes }));
vi.mock('../modules/cortesias/cortesias.service.js', () => ({ cortesiasService: cortesias }));
vi.mock('../services/billingService.js', () => ({ billingService: billing }));
vi.mock('../services/emailService.js', () => ({ emailService: email }));
vi.mock('../services/auditLogService.js', () => ({ auditLogService: audit }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { gratuidadeService } = await import('../modules/cortesias/gratuidade.service.js');

const DIA = 86_400_000;
const AGORA = new Date('2027-07-10T06:10:00Z');
const em = (d: number) => new Date(AGORA.getTime() + d * DIA);
const linha = (p = {}) => ({
  id: 'c1', business_id: 'b1', embaixador_id: 'e1', fim: em(20), garantida_ate: null, conquistada_em: em(-60),
  tolerancia_desde: null, assinatura_cancelada: false, ...p,
});
const sem = (p = {}) => ({
  embaixador_id: 'e1', business_id: 'b1', plano_atual: 'basico', subscription_status: 'incomplete', ativo: true,
  ultima_situacao: 'vencida', plano_cortesia: 'profissional', ...p,
});
const ativos = (m: Record<string, number>) => indicacoes.ativosDe.mockResolvedValue(new Map(Object.entries(m)));
const acoes = () => audit.logAdminAction.mock.calls.map((c) => c[0].actionType);

beforeEach(() => {
  vi.resetAllMocks();
  for (const f of [repo.ativas, repo.semCortesia, repo.conquistasSemAviso, repo.faltasSemAviso, repo.terminosSemAviso]) f.mockResolvedValue([]);
  repo.manter.mockResolvedValue(true);
  repo.tolerar.mockResolvedValue(true);
  billing.moverCobrancaRecorrente.mockResolvedValue(true);
  for (const f of Object.values(email)) f.mockResolvedValue({ delivered: true });
  ativos({});
});

describe('rodar', () => {
  it('3 ativos: avança o fim e a cobrança do cartão vai para 2 dias depois, antes de gravar', async () => {
    repo.ativas.mockResolvedValue([linha()]);
    ativos({ e1: 3 });
    const ordem: string[] = [];
    billing.moverCobrancaRecorrente.mockImplementation(async () => { ordem.push('asaas'); return true; });
    repo.manter.mockImplementation(async () => { ordem.push('banco'); return true; });
    const r = await gratuidadeService.rodar(AGORA);
    const novo = repo.manter.mock.calls[0][0];
    expect(novo).toMatchObject({ id: 'c1', fimLido: em(20), cobrancaAdiada: true });
    expect(billing.moverCobrancaRecorrente).toHaveBeenCalledWith('b1', new Date(novo.fim.getTime() + 2 * DIA));
    expect(ordem).toEqual(['asaas', 'banco']);
    expect(estado.invalidar).toHaveBeenCalledWith('b1');
    expect(acoes()).toEqual(['GRATUIDADE_MANTIDA']);
    expect(r).toMatchObject({ mantidas: 1, falharam: new Set() });
  });

  it('conquista com fim distante não mexe na cobrança', async () => {
    repo.ativas.mockResolvedValue([linha({ fim: em(80), conquistada_em: null })]);
    ativos({ e1: 4 });
    await gratuidadeService.rodar(AGORA);
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(repo.manter).toHaveBeenCalledWith(expect.objectContaining({ fim: em(80), cobrancaAdiada: null }));
    expect(acoes()).toEqual(['GRATUIDADE_CONQUISTADA']);
  });

  it('caiu para 2: abre a tolerância e antecipa a cobrança', async () => {
    repo.ativas.mockResolvedValue([linha({ fim: em(50) })]);
    ativos({ e1: 2 });
    await gratuidadeService.rodar(AGORA);
    const fim = new Date('2027-08-10T02:59:59.999Z');
    expect(billing.moverCobrancaRecorrente).toHaveBeenCalledWith('b1', new Date(fim.getTime() + 2 * DIA));
    expect(repo.tolerar).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', fim, agora: AGORA }));
    expect(acoes()).toEqual(['GRATUIDADE_TOLERANCIA']);
  });

  it('assinatura já cancelada na concessão: não há cobrança a mover', async () => {
    repo.ativas.mockResolvedValue([linha({ assinatura_cancelada: true })]);
    ativos({ e1: 3 });
    await gratuidadeService.rodar(AGORA);
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(repo.manter).toHaveBeenCalled();
  });

  it('Asaas fora: não grava, segue para o próximo e devolve quem falhou', async () => {
    repo.ativas.mockResolvedValue([linha(), linha({ id: 'c2', business_id: 'b2', embaixador_id: 'e2' })]);
    ativos({ e1: 3, e2: 3 });
    billing.moverCobrancaRecorrente.mockRejectedValueOnce(new Error('Asaas fora'));
    const r = await gratuidadeService.rodar(AGORA);
    expect(repo.manter).toHaveBeenCalledTimes(1);
    expect(repo.manter.mock.calls[0][0].id).toBe('c2');
    expect(r.falharam).toEqual(new Set(['c1']));
  });

  it('a cortesia mudou no meio (0 linhas): não audita', async () => {
    repo.ativas.mockResolvedValue([linha()]);
    ativos({ e1: 3 });
    repo.manter.mockResolvedValue(false);
    await gratuidadeService.rodar(AGORA);
    expect(audit.logAdminAction).not.toHaveBeenCalled();
  });

  it('falha só na auditoria não conta como falha', async () => {
    repo.ativas.mockResolvedValue([linha()]);
    ativos({ e1: 3 });
    audit.logAdminAction.mockRejectedValue(new Error('x'));
    expect((await gratuidadeService.rodar(AGORA)).falharam.size).toBe(0);
  });

  it('voltou a ter 3: reativa no plano da última cortesia', async () => {
    repo.semCortesia.mockResolvedValue([sem(), sem({ embaixador_id: 'e2', business_id: 'b2', ultima_situacao: 'encerrada' })]);
    ativos({ e1: 3, e2: 3 });
    const r = await gratuidadeService.rodar(AGORA);
    expect(cortesias.conceder).toHaveBeenCalledTimes(1);
    expect(cortesias.conceder).toHaveBeenCalledWith('b1', expect.objectContaining({ plano: 'profissional', prazoMeses: 1 }), null, null, { automatica: true });
    expect(r.reativadas).toBe(1);
  });
});

describe('rotina diária', () => {
  it('mantém antes de vencer, não vence quem falhou, e avisa no fim', async () => {
    repo.ativas.mockResolvedValue([linha()]);
    ativos({ e1: 3 });
    billing.moverCobrancaRecorrente.mockRejectedValue(new Error('Asaas fora'));
    await gratuidadeService.rotinaDiaria(AGORA);
    expect(cortesias.vencerExpiradas).toHaveBeenCalledWith(AGORA, new Set(['c1']));
    expect(cortesias.vencerExpiradas.mock.invocationCallOrder[0]).toBeLessThan(repo.terminosSemAviso.mock.invocationCallOrder[0]);
  });
  it('sem conseguir contar os ativos, ninguém vence', async () => {
    repo.ativas.mockResolvedValue([linha()]);
    indicacoes.ativosDe.mockRejectedValue(new Error('banco'));
    await expect(gratuidadeService.rotinaDiaria(AGORA)).rejects.toThrow('banco');
    expect(cortesias.vencerExpiradas).not.toHaveBeenCalled();
  });
});

describe('avisos', () => {
  const p = (x = {}) => ({ id: 'c1', embaixador_id: 'e1', email: 'ana@x.com', nome: 'Ana', fim: em(27), aprovado: true, cobranca_volta: true, ...x });

  it('a falta só vira e-mail no 3º dia', async () => {
    await gratuidadeService.avisar(AGORA);
    const corte = repo.faltasSemAviso.mock.calls[0][0] as Date;
    expect(em(-2).getTime()).toBeGreaterThan(corte.getTime());
    expect(new Date(em(-3).getTime() + 60_000).getTime()).toBeLessThan(corte.getTime()); // rotina alguns segundos adiantada
  });
  it('envia com os ativos e a data, e marca', async () => {
    repo.faltasSemAviso.mockResolvedValue([p()]);
    ativos({ e1: 2 });
    await gratuidadeService.avisar(AGORA);
    expect(email.sendGratuidadeRepor).toHaveBeenCalledWith({ to: 'ana@x.com', nome: 'Ana', ativos: 2, ate: em(27) });
    expect(repo.marcarAviso).toHaveBeenCalledWith('c1', 'falta');
  });
  it('e-mail que não saiu fica para amanhã e não impede os outros', async () => {
    repo.conquistasSemAviso.mockResolvedValue([p(), p({ id: 'c2' })]);
    repo.terminosSemAviso.mockResolvedValue([p({ id: 'c3', cobranca_volta: false, aprovado: false })]);
    email.sendGratuidadeAtiva.mockRejectedValueOnce(new Error('fora')).mockResolvedValueOnce({ delivered: false });
    await gratuidadeService.avisar(AGORA);
    expect(repo.marcarAviso.mock.calls).toEqual([['c3', 'termino']]);
    expect(email.sendGratuidadeTerminou).toHaveBeenCalledWith({ to: 'ana@x.com', nome: 'Ana', cobrancaVolta: false, podeVoltar: false });
  });
});

it('dependemDoAdmin: tem 3 ativos, mas a cortesia não volta sozinha', async () => {
  repo.semCortesia.mockResolvedValue([sem(), sem({ embaixador_id: 'e2', ultima_situacao: null, plano_cortesia: null })]);
  ativos({ e1: 3, e2: 3 });
  expect(await gratuidadeService.dependemDoAdmin()).toEqual(new Set(['e2']));
});
