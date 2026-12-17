// Deploy no EasyPanel, um serviço por vez: montar os dois juntos pesa demais na VPS. Cada um só conta como
// publicado quando a rota de saúde responde com o commit deste deploy. Só o uptime não basta: numa queda da
// VPS, o contêiner antigo reinicia e parece novo.
import { pathToFileURL } from 'node:url';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const ehCommit = (v) => typeof v === 'string' && /^[0-9a-f]{7,40}$/i.test(v);

async function lerSaude(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    const corpo = r.ok ? await r.json() : null;
    return corpo?.status === 'ok' ? corpo : null;
  } catch {
    return null;
  }
}

/** O EasyPanel monta a ponta da main, que pode já ter um commit mais novo que o deste deploy: também vale. */
export function comparador({ commit, repositorio, token, api = 'https://api.github.com' }) {
  const vistos = new Map();
  return async (versao) => {
    if (commit.startsWith(versao)) return true;
    if (vistos.has(versao)) return vistos.get(versao);
    try {
      const r = await fetch(`${api}/repos/${repositorio}/compare/${commit}...${versao}`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok && r.status !== 404) return false;
      const contem = r.ok && ['ahead', 'identical'].includes((await r.json()).status);
      vistos.set(versao, contem);
      return contem;
    } catch {
      return false;
    }
  };
}

/** Devolve 'ja-no-ar', 'publicado' ou 'sem-versao'. Lança se não trocar no prazo. */
export async function publicar({ nome, saude, webhook }, { contem, prazoMs, esperaMs, log = console.log }) {
  const antes = await lerSaude(saude);
  if (ehCommit(antes?.versao) && (await contem(antes.versao))) {
    log(`${nome}: já está no ar com este código`);
    return 'ja-no-ar';
  }

  const inicio = Date.now();
  let resposta;
  try {
    resposta = await fetch(webhook, { method: 'POST', signal: AbortSignal.timeout(60_000) });
  } catch {
    // Sem o erro original: ele pode trazer o endereço do webhook, que é secreto.
    throw new Error(`${nome}: o EasyPanel não respondeu ao pedido de deploy`);
  }
  if (!resposta.ok) throw new Error(`${nome}: o EasyPanel recusou o pedido de deploy (${resposta.status})`);
  log(`${nome}: montagem pedida`);

  let ultima = 'sem resposta';
  while (Date.now() - inicio < prazoMs) {
    const corpo = await lerSaude(saude);
    if (corpo) {
      if (ehCommit(corpo.versao)) {
        ultima = corpo.versao;
        if (await contem(corpo.versao)) {
          log(`${nome}: no ar (${corpo.versao.slice(0, 8)})`);
          return 'publicado';
        }
      } else if (!('versao' in corpo)) {
        ultima = 'anterior à conferência de versão';
      } else {
        ultima = 'não informada';
        // Imagem montada sem GIT_SHA: resta o uptime.
        if (Date.now() - corpo.uptime * 1000 >= inicio) {
          log(`::warning::${nome}: subiu um contêiner depois do pedido, mas sem informar a versão. Confira no EasyPanel.`);
          return 'sem-versao';
        }
      }
    }
    await dormir(esperaMs);
  }
  throw new Error(
    `${nome}: a versão nova não entrou no ar em ${Math.round(prazoMs / 60_000)} min (no ar: ${ultima}). Veja a montagem no EasyPanel.`,
  );
}

async function principal() {
  const env = (nome) => {
    if (!process.env[nome]) throw new Error(`Falta a variável ${nome}`);
    return process.env[nome];
  };
  const contem = comparador({ commit: env('GITHUB_SHA'), repositorio: env('GITHUB_REPOSITORY'), token: env('GITHUB_TOKEN') });
  const opcoes = { contem, prazoMs: 30 * 60_000, esperaMs: 10_000 };
  // A API primeiro: o site novo pode depender dela. Se ela falhar, o site não é publicado.
  await publicar({ nome: 'API', saude: 'https://api.easyagendamais.com.br/health', webhook: env('DEPLOY_BACKEND') }, opcoes);
  await publicar({ nome: 'Site', saude: 'https://www.easyagendamais.com.br/api/saude', webhook: env('DEPLOY_FRONTEND') }, opcoes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch((erro) => {
    console.log(`::error::${erro.message}`);
    process.exit(1);
  });
}
