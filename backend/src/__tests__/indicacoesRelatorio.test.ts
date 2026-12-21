import { vi, describe, it, expect, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({ indicadosDe: vi.fn(), cortesiasDe: vi.fn(), doNegocio: vi.fn() }));
vi.mock('../modules/indicacoes/indicacoes.repository.js', () => ({ indicacoesRepository: repo }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
const { indicacoesService } = await import('../modules/indicacoes/indicacoes.service.js');

const AGORA = new Date('2027-01-10T12:00:00Z');
const ind = (p: Record<string, unknown>) => ({
  embaixador_id: 'e1', business_id: 'b1', negocio: 'Studio', criado_em: new Date('2026-12-16T12:00:00Z'),
  origem: 'link', situacao: 'valida', motivo: null, primeiro_pagamento_em: null, negocio_ativo: true, em_cortesia: false,
  status_assinatura: 'active', inadimplente_desde: null, fim_do_periodo: new Date('2027-01-20T00:00:00Z'), ...p,
});

beforeEach(() => {
  vi.resetAllMocks();
  repo.cortesiasDe.mockResolvedValue([]);
});

describe('relatório por embaixador', () => {
  it('conta cadastros e pagantes, sem a autoindicação, os ativos e a gratuidade', async () => {
    repo.indicadosDe.mockResolvedValue([
      ind({ primeiro_pagamento_em: new Date('2026-12-20T00:00:00Z') }),
      ind({ business_id: 'b2' }),
      ind({ business_id: 'b3', situacao: 'autoindicacao', motivo: 'whatsapp', primeiro_pagamento_em: new Date('2026-12-21T00:00:00Z') }),
      ind({ business_id: 'b4', embaixador_id: 'e2', primeiro_pagamento_em: new Date('2026-12-21T00:00:00Z') }),
    ]);
    repo.cortesiasDe.mockResolvedValue([
      { embaixador_id: 'e1', aprovado: true, fim: new Date('2027-03-15T12:00:00Z'), encerrada_em: null, situacao: 'ativa', conquistada_em: null, tolerancia_desde: null },
    ]);
    const r = await indicacoesService.relatorio(['e1', 'e2', 'e3'], AGORA);
    expect(r.get('e1')).toMatchObject({ cadastros: 2, pagantes: 1, ativos: 1, gratuidade: { situacao: 'inicial', fim: '2027-03-15T12:00:00.000Z' } });
    expect(r.get('e2')).toEqual({ cadastros: 1, pagantes: 1, ativos: 1, gratuidade: null });
    expect(r.get('e3')).toEqual({ cadastros: 0, pagantes: 0, ativos: 0, gratuidade: null });
  });
  it('sem embaixadores não consulta o banco', async () => {
    expect((await indicacoesService.relatorio([], AGORA)).size).toBe(0);
    expect(repo.indicadosDe).not.toHaveBeenCalled();
  });
  it('ativosDe conta só quem está em dia, por embaixador', async () => {
    repo.indicadosDe.mockResolvedValue([
      ind({ primeiro_pagamento_em: new Date('2026-12-20T00:00:00Z') }),
      ind({ business_id: 'b2', primeiro_pagamento_em: new Date('2026-12-20T00:00:00Z'), status_assinatura: 'past_due' }),
      ind({ business_id: 'b3', embaixador_id: 'e2', primeiro_pagamento_em: new Date('2026-12-20T00:00:00Z'), em_cortesia: true }),
    ]);
    expect(await indicacoesService.ativosDe(['e1', 'e2', 'e1'], AGORA)).toEqual(new Map([['e1', 1], ['e2', 0]]));
    expect(repo.indicadosDe).toHaveBeenCalledWith(['e1', 'e2']);
  });
  it('lista os indicados com a situação e o dia do pagamento', async () => {
    repo.indicadosDe.mockResolvedValue([ind({ primeiro_pagamento_em: new Date('2026-12-20T00:00:00Z') })]);
    expect(await indicacoesService.indicados('e1', AGORA)).toEqual([{
      negocioId: 'b1', negocio: 'Studio', criadoEm: '2026-12-16T12:00:00.000Z', origem: 'link', situacao: 'valida',
      motivo: null, primeiroPagamentoEm: '2026-12-20', ativo: true,
    }]);
  });
});
