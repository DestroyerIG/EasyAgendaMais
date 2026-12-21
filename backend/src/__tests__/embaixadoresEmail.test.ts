import { it, expect, vi, afterEach } from 'vitest';

const { emailService } = await import('../services/emailService.js');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('e-mail de recusa leva o motivo, sem deixar passar HTML', async () => {
  vi.stubEnv('RESEND_API_KEY', 'teste');
  vi.stubEnv('RESEND_FROM', 'EasyAgenda+ <nao-responda@site.test>');
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: '1' }), text: async () => '' });
  vi.stubGlobal('fetch', fetchMock);
  const r = await emailService.sendRecusaEmbaixador({ to: 'ana@ex.com', nome: 'Ana Souza', motivo: 'Perfil <b>fora</b> do setor' });
  expect(r.delivered).toBe(true);
  const corpo = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { html: string; text: string };
  expect(corpo.text).toContain('Olá, Ana.');
  expect(corpo.text).toContain('Motivo: Perfil <b>fora</b> do setor');
  expect(corpo.html).toContain('Perfil &lt;b&gt;fora');
  expect(corpo.text).toContain('se candidatar de novo');
});

it('e-mail de aprovação diz onde ver os resultados e como criar a conta', async () => {
  vi.stubEnv('RESEND_API_KEY', 'teste');
  vi.stubEnv('RESEND_FROM', 'EasyAgenda+ <nao-responda@site.test>');
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: '1' }), text: async () => '' });
  vi.stubGlobal('fetch', fetchMock);
  const r = await emailService.sendAprovacaoEmbaixador({ to: 'ana@ex.com', nome: 'Ana Souza', link: 'https://site.test/cadastro?ref=ana', codigo: 'ana' });
  expect(r.delivered).toBe(true);
  const corpo = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { html: string; text: string };
  for (const parte of [corpo.html, corpo.text]) {
    expect(parte).toMatch(/Embaixador/);
    expect(parte).toContain('mesmo e-mail da candidatura');
    expect(parte).toContain('Com 3 indicados ativos');
    expect(parte).not.toContain('a cada período');
  }
});

it('avisos da gratuidade: ativa, faltam indicados e fim', async () => {
  vi.stubEnv('RESEND_API_KEY', 'teste');
  vi.stubEnv('RESEND_FROM', 'EasyAgenda+ <nao-responda@site.test>');
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: '1' }), text: async () => '' });
  vi.stubGlobal('fetch', fetchMock);
  const para = { to: 'ana@ex.com', nome: 'Ana Souza' };
  await emailService.sendGratuidadeAtiva(para);
  await emailService.sendGratuidadeRepor({ ...para, ativos: 2, ate: new Date('2027-08-10T02:59:59.999Z') });
  await emailService.sendGratuidadeTerminou({ ...para, cobrancaVolta: true, podeVoltar: true });
  await emailService.sendGratuidadeTerminou({ ...para, cobrancaVolta: false, podeVoltar: false });
  const textos = fetchMock.mock.calls.map((c) => (JSON.parse(c[1].body as string) as { text: string }).text);
  expect(textos[0]).toContain('Você tem 3 indicados ativos');
  expect(textos[1]).toContain('2 de 3 indicados ativos');
  expect(textos[1]).toContain('grátis até 09/08/2027');
  expect(textos[2]).toContain('A cobrança no cartão cadastrado volta');
  expect(textos[2]).toContain('a gratuidade volta');
  expect(textos[3]).not.toContain('cartão');
  expect(textos[3]).not.toContain('a gratuidade volta');
});
