import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { buffer } from 'node:stream/consumers';
import { createGzip } from 'node:zlib';

const PRAZO_MS = 10 * 60_000;

// Formato custom: o "Restaurar" do EasyPanel descompacta o arquivo e o entrega ao pg_restore, que
// recusa SQL puro. A compactação fica só com o gzip.
// Sem dono e sem permissões: a cópia entra num Postgres novo, com outro usuário.
const PG_DUMP = {
  comando: 'pg_dump',
  argumentos: ['--format=custom', '--compress=0', '--no-owner', '--no-privileges'],
};

/**
 * Cópia do banco como as do EasyPanel (.sql.gz no nome, formato custom do pg_dump por dentro).
 * Fica na memória, já compactada: serve enquanto a cópia tiver poucas dezenas de MB.
 */
export const gerarCopia = async (databaseUrl: string, programa = PG_DUMP): Promise<Buffer> => {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');

  // Pelo ambiente, a senha não aparece na lista de processos. E o pg_dump recusaria os
  // parâmetros do Prisma que vêm no endereço (schema, connection_limit).
  const processo = spawn(programa.comando, programa.argumentos, {
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: PRAZO_MS,
    env: {
      PATH: process.env.PATH,
      PGHOST: url.hostname,
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGCONNECT_TIMEOUT: '15',
      ...(sslmode ? { PGSSLMODE: sslmode } : {}),
    },
  });

  let erros = '';
  let bytes = 0;
  processo.stderr.on('data', (p: Buffer) => { erros = (erros + p.toString()).slice(-1000); });
  processo.stdout.on('data', (p: Buffer) => { bytes += p.length; });

  const [copia, [codigo, sinal]] = await Promise.all([
    buffer(processo.stdout.pipe(createGzip())),
    once(processo, 'close') as Promise<[number | null, string | null]>,
  ]);
  if (codigo !== 0) {
    throw new Error(`${programa.comando} terminou com ${sinal ? `o sinal ${sinal}` : `código ${codigo}`}: ${erros.trim()}`);
  }
  if (bytes === 0) throw new Error('A cópia saiu vazia');
  return copia;
};
