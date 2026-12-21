import { vi, describe, it, beforeEach, expect } from 'vitest';

const prismaMock = vi.hoisted(() => ({ $queryRaw: vi.fn(), $executeRaw: vi.fn() }));
const auditMock = vi.hoisted(() => ({ logAdminAction: vi.fn() }));
vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
const emailMock = vi.hoisted(() => ({ sendAprovacaoEmbaixador: vi.fn(), sendRecusaEmbaixador: vi.fn(), getFrontendBaseUrl: () => 'https://site.test' }));
const relatorioMock = vi.hoisted(() => ({ relatorio: vi.fn() }));
const gratuidadeMock = vi.hoisted(() => ({ dependemDoAdmin: vi.fn() }));
vi.mock('../modules/cortesias/gratuidade.service.js', () => ({ gratuidadeService: gratuidadeMock }));
vi.mock('../services/emailService.js', () => ({ emailService: emailMock }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: relatorioMock }));
vi.mock('../services/auditLogService.js', () => ({ auditLogService: auditMock }));

const { embaixadoresService } = await import('../modules/embaixadores/embaixadores.service.js');

const sql = (s: TemplateStringsArray) => s.join('?').replace(/\s+/g, ' ');
let respostas: Array<[string, unknown[]]>;
const executadas: Array<{ sql: string; valores: unknown[] }> = [];

const base = {
  nome: 'Ana Souza',
  whatsapp: '11988887777',
  email: 'ana@exemplo.com',
  cidade: 'São Paulo',
  uf: 'SP',
  perfil: 'influenciador' as const,
  segmento: 'nail' as const,
  planoDivulgacao: 'Vou postar stories semanais mostrando a agenda.',
  jaUsa: false,
  apelido: 'João Silva',
  aceitouTermos: true as const,
};
const ID = '11111111-1111-4111-8111-111111111111';
const admin = { userId: 'admin1', businessId: null };

beforeEach(() => {
  vi.clearAllMocks();
  executadas.length = 0;
  respostas = [];
  emailMock.sendAprovacaoEmbaixador.mockResolvedValue({ delivered: true, mode: 'smtp' });
  emailMock.sendRecusaEmbaixador.mockResolvedValue({ delivered: true, mode: 'smtp' });
  relatorioMock.relatorio.mockResolvedValue(new Map());
  gratuidadeMock.dependemDoAdmin.mockResolvedValue(new Set());
  prismaMock.$queryRaw.mockImplementation(async (s: TemplateStringsArray) => {
    const texto = sql(s);
    for (const [chave, linhas] of respostas) if (texto.includes(chave)) return linhas;
    return [];
  });
  prismaMock.$executeRaw.mockImplementation(async (s: TemplateStringsArray, ...valores: unknown[]) => {
    executadas.push({ sql: sql(s), valores });
    return 1;
  });
});

describe('candidatar', () => {
  it('honeypot preenchido é ignorado sem gravar', async () => {
    const r = await embaixadoresService.candidatar({ ...base, site: 'http://spam' }, null);
    expect(r).toEqual({ ignorado: true });
    expect(prismaMock.$executeRaw).not.toHaveBeenCalled();
  });

  it('grava o apelido normalizado', async () => {
    await embaixadoresService.candidatar(base, null);
    const insert = executadas.find((e) => e.sql.includes('INSERT INTO embaixadores'));
    expect(insert?.valores).toContain('joao-silva');
  });

  it('apelido inválido vira 400', async () => {
    await expect(embaixadoresService.candidatar({ ...base, apelido: '!!' }, null)).rejects.toMatchObject({
      statusCode: 400,
      code: 'APELIDO_INVALIDO',
    });
  });

  it('pendente com o mesmo e-mail ou WhatsApp vira 409', async () => {
    respostas.push(['AND (email', [{ status: 'pendente' }]]);
    await expect(embaixadoresService.candidatar(base, null)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CANDIDATURA_PENDENTE',
    });
  });

  it('quem já participa (aprovado, pausado, encerrado) não se candidata de novo', async () => {
    for (const status of ['aprovado', 'pausado', 'encerrado']) {
      respostas = [['AND (email', [{ status }]]];
      await expect(embaixadoresService.candidatar(base, null)).rejects.toMatchObject({
        statusCode: 409,
        code: 'JA_PARTICIPA',
      });
    }
    expect(prismaMock.$executeRaw).not.toHaveBeenCalled();
  });

  it('apelido já reservado vira 409', async () => {
    respostas.push(['WHERE apelido', [{ id: ID }]]);
    await expect(embaixadoresService.candidatar(base, null)).rejects.toMatchObject({ code: 'APELIDO_EM_USO' });
  });

  it('corrida no índice único (23505) vira 409', async () => {
    prismaMock.$executeRaw.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2010', meta: { code: '23505' } }));
    await expect(embaixadoresService.candidatar(base, null)).rejects.toMatchObject({ code: 'APELIDO_EM_USO' });
  });

  it('grava o negócio quando vem do painel', async () => {
    await embaixadoresService.candidatar(base, 'biz-1');
    expect(executadas[0]?.valores).toContain('biz-1');
  });
});

describe('apelidoDisponivel', () => {
  it('responde com o apelido normalizado', async () => {
    expect(await embaixadoresService.apelidoDisponivel('Ana Nails')).toEqual({ apelido: 'ana-nails', disponivel: true });
  });
  it('apelido inválido não está disponível', async () => {
    expect(await embaixadoresService.apelidoDisponivel('a')).toEqual({ apelido: 'a', disponivel: false });
  });
});

describe('minha', () => {
  it('acha a candidatura pelo negócio ou pelo e-mail da dona', async () => {
    respostas.push(['lower(email)', [{ id: ID, status: 'aprovado', apelido: 'bia' }]]);
    expect(await embaixadoresService.minha('biz-1', 'Bia@Ex.com')).toEqual({ status: 'aprovado', apelido: 'bia' });
    const chamada = prismaMock.$queryRaw.mock.calls[0] as unknown[];
    expect(chamada.slice(1)).toEqual(['biz-1', 'bia@ex.com']);
  });

  it('o e-mail só vale sem negócio ligado, e a candidatura ativa vem antes da mais recente', async () => {
    await embaixadoresService.minha('biz-1', 'bia@ex.com');
    const consulta = sql(prismaMock.$queryRaw.mock.calls[0][0] as TemplateStringsArray);
    expect(consulta).toContain('business_id IS NULL AND lower(email)');
    expect(consulta).toContain("ORDER BY (status IN ('aprovado', 'pausado')) DESC, criado_em DESC");
  });
});

describe('painel', () => {
  const gratuidade = { situacao: 'inicial', fim: '2027-03-16T15:00:00.000Z' };
  const candidatura = (status: string) => respostas.push(['lower(email)', [{ id: ID, status, apelido: 'bia' }]]);

  it('aprovado vê link, totais e gratuidade, e nada sobre os indicados', async () => {
    candidatura('aprovado');
    relatorioMock.relatorio.mockResolvedValue(new Map([[ID, { cadastros: 7, pagantes: 4, ativos: 2, gratuidade }]]));
    expect(await embaixadoresService.painel('biz-1', 'bia@ex.com')).toEqual({
      status: 'aprovado',
      apelido: 'bia',
      link: 'https://site.test/cadastro?ref=bia',
      cadastros: 7,
      pagantes: 4,
      ativos: 2,
      meta: 3,
      gratuidade,
      descontoPercentual: 30,
      diasTolerancia: 30,
    });
    expect(relatorioMock.relatorio).toHaveBeenCalledWith([ID]);
  });

  it('pausado vê os números, sem link nem código', async () => {
    candidatura('pausado');
    relatorioMock.relatorio.mockResolvedValue(new Map([[ID, { cadastros: 7, pagantes: 4, ativos: 0, gratuidade: null }]]));
    expect(await embaixadoresService.painel('biz-1', 'bia@ex.com')).toMatchObject({ status: 'pausado', apelido: null, link: null, cadastros: 7 });
  });

  it.each(['pendente', 'recusado', 'encerrado'])('%s não tem painel', async (status) => {
    candidatura(status);
    expect(await embaixadoresService.painel('biz-1', 'bia@ex.com')).toBeNull();
    expect(relatorioMock.relatorio).not.toHaveBeenCalled();
  });

  it('sem candidatura não tem painel', async () => {
    expect(await embaixadoresService.painel('biz-1', 'bia@ex.com')).toBeNull();
  });
});

describe('decidir', () => {
  it('404 quando não existe', async () => {
    await expect(embaixadoresService.decidir(ID, 'aprovar', admin)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('transição inválida vira 409 sem UPDATE', async () => {
    respostas.push(['FROM embaixadores WHERE id', [{ status: 'recusado', business_id: null }]]);
    await expect(embaixadoresService.decidir(ID, 'aprovar', admin)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TRANSICAO_INVALIDA',
    });
    expect(prismaMock.$executeRaw).not.toHaveBeenCalled();
  });

  it('recusar exige motivo de pelo menos 5 caracteres', async () => {
    respostas.push(['FROM embaixadores WHERE id', [{ status: 'pendente', business_id: null }]]);
    await expect(embaixadoresService.decidir(ID, 'recusar', admin, 'não')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.$executeRaw).not.toHaveBeenCalled();
  });

  it('aprovar grava quem decidiu e audita', async () => {
    respostas.push(['FROM embaixadores WHERE id', [{ status: 'pendente', business_id: 'biz-1' }]]);
    await embaixadoresService.decidir(ID, 'aprovar', admin);
    const upd = executadas.find((e) => e.sql.includes('UPDATE embaixadores'));
    expect(upd?.valores).toEqual(expect.arrayContaining(['aprovado', 'admin1', ID, 'pendente']));
    expect(auditMock.logAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actionType: 'EMBAIXADOR_APROVAR', resourceId: ID, targetBusinessId: 'biz-1' }),
    );
  });

  const pendente = { status: 'pendente', business_id: null, nome: 'Ana Souza', email: 'ana@x.com', apelido: 'ana' };

  it('aprovar liga o negócio de mesmo e-mail e envia o e-mail com link e código', async () => {
    respostas.push(['FROM embaixadores WHERE id', [pendente]]);
    expect(await embaixadoresService.decidir(ID, 'aprovar', admin)).toEqual({ emailEnviado: true });
    expect(executadas.some((e) => e.sql.includes('FROM businesses b') && e.valores.includes(ID))).toBe(true);
    expect(emailMock.sendAprovacaoEmbaixador).toHaveBeenCalledWith({
      to: 'ana@x.com', nome: 'Ana Souza', link: 'https://site.test/cadastro?ref=ana', codigo: 'ana',
    });
  });

  it('falha no e-mail mantém a aprovação e avisa o admin', async () => {
    respostas.push(['FROM embaixadores WHERE id', [pendente]]);
    emailMock.sendAprovacaoEmbaixador.mockRejectedValue(new Error('smtp fora'));
    expect(await embaixadoresService.decidir(ID, 'aprovar', admin)).toEqual({ emailEnviado: false });
  });

  it('recusar envia o e-mail com o motivo, sem ligar negócio', async () => {
    respostas.push(['FROM embaixadores WHERE id', [pendente]]);
    expect(await embaixadoresService.decidir(ID, 'recusar', admin, ' Perfil fora do setor ')).toEqual({ emailEnviado: true });
    expect(emailMock.sendRecusaEmbaixador).toHaveBeenCalledWith({ to: 'ana@x.com', nome: 'Ana Souza', motivo: 'Perfil fora do setor' });
    expect(emailMock.sendAprovacaoEmbaixador).not.toHaveBeenCalled();
    expect(executadas.some((e) => e.sql.includes('FROM businesses b'))).toBe(false);
  });

  it('falha no e-mail mantém a recusa e avisa o admin', async () => {
    respostas.push(['FROM embaixadores WHERE id', [pendente]]);
    emailMock.sendRecusaEmbaixador.mockRejectedValue(new Error('smtp fora'));
    expect(await embaixadoresService.decidir(ID, 'recusar', admin, 'Perfil fora do setor')).toEqual({ emailEnviado: false });
  });

  it('outras ações não enviam e-mail', async () => {
    respostas.push(['FROM embaixadores WHERE id', [{ ...pendente, status: 'aprovado' }]]);
    expect(await embaixadoresService.decidir(ID, 'pausar', admin)).toEqual({ emailEnviado: null });
    expect(emailMock.sendAprovacaoEmbaixador).not.toHaveBeenCalled();
  });

  it('outra decisão no meio (UPDATE sem linha) vira 409', async () => {
    respostas.push(['FROM embaixadores WHERE id', [{ status: 'pendente', business_id: null }]]);
    prismaMock.$executeRaw.mockResolvedValueOnce(0);
    await expect(embaixadoresService.decidir(ID, 'aprovar', admin)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('aviso da tela Hoje', () => {
  it('diz qual situação já foi fechada', async () => {
    expect(await embaixadoresService.aviso('biz-1')).toEqual({ fechado: null });
    respostas.push(['avisoEmbaixadorFechado', [{ fechado: 'convite' }]]);
    expect(await embaixadoresService.aviso('biz-1')).toEqual({ fechado: 'convite' });
  });

  it('fechar mescla no metadata do negócio, sem apagar o resto', async () => {
    await embaixadoresService.fecharAviso('biz-1', 'aprovado');
    const upd = executadas.find((e) => e.sql.includes('UPDATE businesses'));
    expect(upd?.sql).toContain("COALESCE(metadata, '{}'::jsonb) ||");
    expect(upd?.valores).toEqual(['aprovado', 'biz-1']);
  });
});

describe('listar', () => {
  it('monta o aviso no WhatsApp só para aprovados e recusados', async () => {
    const linha = {
      id: ID, business_id: null, negocio: null, nome: 'Ana Souza', whatsapp: '11988887777', email: 'a@b.com',
      cidade: 'SP', uf: 'SP', perfil: 'dono', segmento: 'nail', rede_social: null, seguidores: null,
      plano_divulgacao: 'x'.repeat(20), ja_usa: true, apelido: 'ana', motivo_recusa: null,
      decidido_em: null, criado_em: new Date('2026-12-14T10:00:00Z'),
    };
    respostas.push(['FROM embaixadores e', [
      { ...linha, status: 'aprovado' },
      { ...linha, id: 'x', status: 'pausado' },
    ]]);
    relatorioMock.relatorio.mockResolvedValue(new Map([[ID, { cadastros: 4, pagantes: 2, ativos: 3, gratuidade: null }]]));
    gratuidadeMock.dependemDoAdmin.mockResolvedValue(new Set([ID]));
    const itens = await embaixadoresService.listar('aprovados');
    expect(itens[0]).toMatchObject({ link: 'https://site.test/cadastro?ref=ana', cadastros: 4, pagantes: 2, ativos: 3, meta: 3, precisaConceder: true });
    expect(itens[1]).toMatchObject({ cadastros: 0, pagantes: 0, ativos: 0, gratuidade: null, precisaConceder: false });
    expect(itens[0]?.avisoWhatsapp).toMatch(/^https:\/\/wa\.me\/5511988887777\?text=/);
    expect(itens[1]?.avisoWhatsapp).toBeNull();
    expect(itens[0]?.criadoEm).toBe('2026-12-14T10:00:00.000Z');
  });
});
