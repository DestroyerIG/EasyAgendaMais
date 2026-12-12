// Copia as fotos do Supabase Storage para o disco do servidor (UPLOAD_DIR) e, com
// --reescrever-urls, troca no banco os links públicos do Supabase pelos da API.
// Plano: docs/design/auth-proprio-postgres.md, seções 2.7 e 3.
//
//   professional-photos (público)  -> UPLOAD_DIR/publico/<mesmo caminho>
//   client-photos       (privado)  -> UPLOAD_DIR/clientes/<mesmo caminho>
//
// Copiar pode rodar quantas vezes precisar: arquivo que já está no disco com o mesmo tamanho é pulado.
// Reescrever os links só no dia da virada, com o banco novo e com autorização do dono.
//
// Uso (na pasta backend; as chaves vêm do ambiente, nunca da linha de comando):
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... UPLOAD_DIR=/data/uploads \
//     npx tsx src/scripts/migrar-fotos.ts
//   DATABASE_URL=... BACKEND_URL=https://api.seudominio.com.br SUPABASE_URL=https://<ref>.supabase.co \
//     npx tsx src/scripts/migrar-fotos.ts --reescrever-urls [--aplicar]
// Sem --aplicar, a reescrita só mostra quantas linhas mudariam.
import { stat } from 'node:fs/promises';
import { caminhoValido, tipoPeloCaminho, tipoPelosBytes, urlPublica, type Area } from '../modules/arquivos/arquivos.rules.js';
import { arquivosStorage, noDisco, pastaRaiz } from '../modules/arquivos/arquivos.storage.js';

const BUCKETS: Array<{ bucket: string; area: Area }> = [
  { bucket: 'professional-photos', area: 'publico' },
  { bucket: 'client-photos', area: 'clientes' },
];
const PAGINA = 100;

function env(nome: string): string {
  const valor = (process.env[nome] ?? '').trim();
  if (!valor) {
    console.error(`Falta a variável ${nome}.`);
    process.exit(1);
  }
  return valor;
}

const supabaseUrl = () => env('SUPABASE_URL').replace(/\/+$/, '');

async function storage(caminho: string, init: RequestInit = {}): Promise<Response> {
  const chave = env('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${supabaseUrl()}/storage/v1${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${chave}`, apikey: chave, ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Storage ${caminho}: HTTP ${res.status} ${await res.text().catch(() => '')}`.slice(0, 300));
  return res;
}

/** Todos os arquivos do bucket, descendo nas pastas (pasta vem sem id). */
async function listar(bucket: string, prefixo = ''): Promise<Array<{ caminho: string; tamanho: number | null }>> {
  const arquivos: Array<{ caminho: string; tamanho: number | null }> = [];
  for (let offset = 0; ; offset += PAGINA) {
    const res = await storage(`/object/list/${bucket}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: prefixo, limit: PAGINA, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    const itens = (await res.json()) as Array<{ name: string; id: string | null; metadata?: { size?: number } | null }>;
    for (const item of itens) {
      const caminho = prefixo ? `${prefixo}/${item.name}` : item.name;
      if (item.id === null) arquivos.push(...(await listar(bucket, caminho)));
      else if (item.name !== '.emptyFolderPlaceholder') arquivos.push({ caminho, tamanho: item.metadata?.size ?? null });
    }
    if (itens.length < PAGINA) break;
  }
  return arquivos;
}

async function tamanhoNoDisco(area: Area, caminho: string): Promise<number | null> {
  try {
    return (await stat(noDisco(area, caminho))).size;
  } catch {
    return null;
  }
}

async function copiar(): Promise<boolean> {
  console.log(`Destino: ${pastaRaiz()}`);
  let problemas = 0;
  for (const { bucket, area } of BUCKETS) {
    const arquivos = await listar(bucket);
    let copiados = 0;
    let pulados = 0;
    console.log(`${bucket} -> ${area}: ${arquivos.length} arquivo(s).`);
    for (const { caminho, tamanho } of arquivos) {
      if (!caminhoValido(caminho)) {
        problemas++;
        console.error(`  FORA DO PADRÃO (não copiado; o link dele vai parar de abrir): ${bucket}/${caminho}`);
        continue;
      }
      if (tamanho !== null && (await tamanhoNoDisco(area, caminho)) === tamanho) {
        pulados++;
        continue;
      }
      try {
        const res = await storage(`/object/${bucket}/${caminho.split('/').map(encodeURIComponent).join('/')}`);
        const conteudo = Buffer.from(await res.arrayBuffer());
        if (tipoPelosBytes(conteudo) !== tipoPeloCaminho(caminho)) {
          // Copia mesmo assim: a rota entrega com o tipo da extensão e nosniff. Fica no relatório.
          console.warn(`  AVISO: conteúdo não bate com a extensão: ${bucket}/${caminho}`);
        }
        await arquivosStorage.gravar(area, caminho, conteudo);
        copiados++;
      } catch (erro) {
        problemas++;
        console.error(`  ERRO em ${bucket}/${caminho}: ${erro instanceof Error ? erro.message : String(erro)}`);
      }
    }
    console.log(`  copiados: ${copiados}, já estavam: ${pulados}`);
  }
  console.log(problemas === 0 ? 'Cópia concluída sem problemas.' : `Cópia concluída com ${problemas} problema(s): veja acima.`);
  return problemas === 0;
}

async function reescrever(aplicar: boolean): Promise<void> {
  const { prisma } = await import('../config/prisma.js');
  const antigo = `${supabaseUrl()}/storage/v1/object/public/professional-photos/`;
  // urlPublica('') termina em "/publico/": o resto do caminho é o mesmo do bucket.
  const novo = urlPublica('');
  console.log(`Trocar "${antigo}" por "${novo}"${aplicar ? '' : ' (simulação; use --aplicar para gravar)'}.`);

  const alvos: Array<{ tabela: string; coluna: string; lista?: boolean }> = [
    { tabela: 'businesses', coluna: 'logo_url' },
    { tabela: 'businesses', coluna: 'cover_url' },
    { tabela: 'businesses', coluna: 'gallery_photos', lista: true },
    { tabela: 'professionals', coluna: 'photo' },
    { tabela: 'depoimentos', coluna: 'logo_url' },
  ];

  await prisma.$transaction(async (tx) => {
    for (const { tabela, coluna, lista } of alvos) {
      // Nomes de tabela e coluna vêm da lista fixa acima; os valores vão como parâmetros.
      const onde = lista
        ? `EXISTS (SELECT 1 FROM unnest("${coluna}") AS u WHERE starts_with(u, $1))`
        : `starts_with("${coluna}", $1)`;
      const [{ total }] = await tx.$queryRawUnsafe<Array<{ total: bigint }>>(
        `SELECT count(*) AS total FROM public."${tabela}" WHERE ${onde}`, antigo
      );
      console.log(`  ${tabela}.${coluna}: ${total} linha(s)`);
      if (!aplicar || total === 0n) continue;
      const valor = lista
        ? `ARRAY(SELECT CASE WHEN starts_with(u, $1) THEN $2 || substr(u, length($1) + 1) ELSE u END FROM unnest("${coluna}") WITH ORDINALITY AS t(u, n) ORDER BY n)`
        : `$2 || substr("${coluna}", length($1) + 1)`;
      await tx.$executeRawUnsafe(`UPDATE public."${tabela}" SET "${coluna}" = ${valor} WHERE ${onde}`, antigo, novo);
    }
  });

  // Sobras: links do Storage que não são do bucket público atual (ex.: o antigo barber-photos, de testes).
  // Esses não têm para onde ir; a lista mostra quais negócios precisam subir a foto de novo.
  const qualquerStorage = `${supabaseUrl()}/storage/`;
  for (const { tabela, coluna, lista } of alvos) {
    const onde = lista
      ? `EXISTS (SELECT 1 FROM unnest("${coluna}") AS u WHERE starts_with(u, $1))`
      : `starts_with("${coluna}", $1)`;
    const [{ total }] = await prisma.$queryRawUnsafe<Array<{ total: bigint }>>(
      `SELECT count(*) AS total FROM public."${tabela}" WHERE ${onde}`, qualquerStorage
    );
    if (total > 0n) console.warn(`  AINDA no Supabase (${aplicar ? 'sem destino' : 'antes de aplicar'}): ${tabela}.${coluna}: ${total} linha(s)`);
  }
  await prisma.$disconnect();
  console.log(aplicar ? 'Links trocados.' : 'Nada foi gravado.');
}

const args = process.argv.slice(2);
const principal = args.includes('--reescrever-urls')
  ? reescrever(args.includes('--aplicar')).then(() => true)
  : copiar();

principal
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((erro) => {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exit(1);
  });
