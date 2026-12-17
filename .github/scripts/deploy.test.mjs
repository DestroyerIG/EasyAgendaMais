import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { comparador, publicar } from './deploy.mjs';

const NOVO = 'a'.repeat(40);
const ANTIGO = 'b'.repeat(40);
const MAIS_NOVO = 'c'.repeat(40);

let servidor, base, pedidos, saude, aoPedir, statusWebhook, logs;
before(async () => {
  servidor = createServer((req, res) => {
    if (req.url === '/saude') {
      const corpo = saude();
      res.statusCode = corpo ? 200 : 502;
      return res.end(corpo ? JSON.stringify({ status: 'ok', uptime: 5000, ...corpo }) : 'Bad Gateway');
    }
    if (req.url === '/webhook-secreto') {
      pedidos += 1;
      aoPedir();
      res.statusCode = statusWebhook;
      return res.end('ok');
    }
    const [de, ate] = req.url.split('/compare/')[1].split('...');
    assert.equal(de, NOVO);
    res.end(JSON.stringify({ status: ate === MAIS_NOVO ? 'ahead' : 'behind' }));
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());
beforeEach(() => {
  pedidos = 0;
  statusWebhook = 200;
  logs = [];
  aoPedir = () => {};
  saude = () => ({ versao: ANTIGO });
});

const rodar = () =>
  publicar(
    { nome: 'Site', saude: `${base}/saude`, webhook: `${base}/webhook-secreto` },
    {
      contem: comparador({ commit: NOVO, repositorio: 'x/y', token: 't', api: base }),
      prazoMs: 400, esperaMs: 10, log: (m) => logs.push(m),
    },
  );

test('publica quando a versão nova entra no ar, mesmo com 502 na troca', async () => {
  aoPedir = () => {
    let n = 0;
    saude = () => ((n += 1) < 3 ? null : { versao: NOVO, uptime: 1 });
  };
  assert.equal(await rodar(), 'publicado');
  assert.equal(pedidos, 1);
});

test('queda da VPS: a versão antiga reinicia e não passa como nova', async () => {
  aoPedir = () => { saude = () => ({ versao: ANTIGO, uptime: 0 }); };
  await assert.rejects(rodar(), /não entrou no ar .*no ar: b{40}/);
});

test('contêiner de antes desta conferência, sem o campo versao, também não passa', async () => {
  aoPedir = () => { saude = () => ({ uptime: 0 }); };
  await assert.rejects(rodar(), /anterior à conferência/);
});

test('a main andou: um commit mais novo que contém este vale', async () => {
  aoPedir = () => { saude = () => ({ versao: MAIS_NOVO }); };
  assert.equal(await rodar(), 'publicado');
});

test('já está no ar: não monta de novo', async () => {
  saude = () => ({ versao: MAIS_NOVO });
  assert.equal(await rodar(), 'ja-no-ar');
  assert.equal(pedidos, 0);
});

test('imagem sem GIT_SHA: vale o uptime, com aviso', async () => {
  saude = () => ({ versao: null });
  aoPedir = () => { const t = Date.now(); saude = () => ({ versao: null, uptime: (Date.now() - t) / 1000 }); };
  assert.equal(await rodar(), 'sem-versao');
  assert.match(logs.at(-1), /^::warning::/);
});

test('EasyPanel recusa ou não responde: falha sem mostrar o endereço secreto', async () => {
  statusWebhook = 500;
  await assert.rejects(rodar(), (e) => /recusou .*500/.test(e.message) && !e.message.includes('secreto'));
  await assert.rejects(
    publicar({ nome: 'Site', saude: `${base}/saude`, webhook: 'http://127.0.0.1:1/webhook-secreto' },
      { contem: async () => false, prazoMs: 50, esperaMs: 10, log: () => {} }),
    (e) => /não respondeu/.test(e.message) && !e.message.includes('secreto'),
  );
});
