import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() }));
const sendAlertaBackup = vi.hoisted(() => vi.fn());
vi.mock('../utils/logger.js', () => ({ default: log }));
vi.mock('../services/emailService.js', () => ({ emailService: { sendAlertaBackup } }));

const { gerarCopia } = await import('../modules/backup/copia.js');
const { conectarBackblaze } = await import('../modules/backup/backblaze.js');
const { criarBackupDiario } = await import('../modules/backup/backup.service.js');

// Faz o papel do pg_dump: um programa de verdade, com saída e código de término.
const programa = (codigo: string) => ({ comando: process.execPath, argumentos: ['-e', codigo] });

describe('gerarCopia', () => {
  it('compacta a saída e passa a conexão por variáveis, fora dos argumentos', async () => {
    const copia = await gerarCopia(
      'postgresql://ana:s%40nha@db.interno:5433/easyagenda?schema=public&connection_limit=5',
      programa('const e=process.env;console.log([e.PGHOST,e.PGPORT,e.PGUSER,e.PGPASSWORD,e.PGDATABASE,e.JWT_SECRET].join("|"))')
    );
    expect(gunzipSync(copia).toString().trim()).toBe('db.interno|5433|ana|s@nha|easyagenda|');
  });

  it('recusa a cópia pela metade: programa que falha depois de escrever', async () => {
    await expect(gerarCopia('postgresql://a:b@h/x', programa('console.log("parte");console.error("conexão caiu");process.exitCode=1')))
      .rejects.toThrow(/código 1.*conexão caiu/s);
  });

  it('recusa a cópia vazia e o programa ausente', async () => {
    await expect(gerarCopia('postgresql://a:b@h/x', programa(''))).rejects.toThrow(/vazia/);
    await expect(gerarCopia('postgresql://a:b@h/x', { comando: 'pg_dump_que_nao_existe', argumentos: [] })).rejects.toThrow();
  });
});

describe('conectarBackblaze', () => {
  let servidor: http.Server;
  let base: string;
  let arquivos: Map<string, Buffer>;
  let falhasDeEnvio: number;
  let bucketDaChave: string | null;

  beforeEach(async () => {
    arquivos = new Map();
    falhasDeEnvio = 0;
    bucketDaChave = 'bucket-1';
    servidor = http.createServer((req, res) => {
      const partes: Buffer[] = [];
      req.on('data', (p) => partes.push(p));
      req.on('end', () => {
        const corpo = Buffer.concat(partes);
        const responder = (status: number, dados: unknown) => { res.statusCode = status; res.end(JSON.stringify(dados)); };
        if (req.url === '/b2api/v3/b2_authorize_account') {
          if (req.headers.authorization !== `Basic ${Buffer.from('id:chave').toString('base64')}`) return responder(401, { code: 'unauthorized' });
          return responder(200, { authorizationToken: 'token', apiInfo: { storageApi: { apiUrl: base, bucketId: bucketDaChave } } });
        }
        if (req.url === '/envio') {
          if (falhasDeEnvio-- > 0) return responder(503, { code: 'service_unavailable' });
          if (createHash('sha1').update(corpo).digest('hex') !== req.headers['x-bz-content-sha1']) return responder(400, { code: 'bad_sha1' });
          arquivos.set(decodeURIComponent(String(req.headers['x-bz-file-name'])), corpo);
          return responder(200, {});
        }
        if (req.headers.authorization !== 'token') return responder(401, {});
        const pedido = JSON.parse(corpo.toString());
        if (pedido.bucketId !== 'bucket-1') return responder(400, {});
        if (req.url === '/b2api/v3/b2_get_upload_url') return responder(200, { uploadUrl: `${base}/envio`, authorizationToken: 'token-envio' });
        if (req.url === '/b2api/v3/b2_list_file_names') {
          return responder(200, { files: [...arquivos.keys()].filter((n) => n.startsWith(pedido.prefix)).map((fileName) => ({ fileName })) });
        }
        return responder(404, {});
      });
    });
    await new Promise<void>((ok) => { servidor.listen(0, '127.0.0.1', ok); });
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterEach(() => { servidor.closeAllConnections(); servidor.close(); });

  it('envia e depois encontra pelo começo do nome', async () => {
    const b2 = await conectarBackblaze('id', 'chave', base);
    expect(await b2.existe('easyagenda/diario/db/2026-12-22')).toBe(false);
    await b2.enviar('easyagenda/diario/db/2026-12-22_02-05.sql.gz', Buffer.from('dados'));
    expect(arquivos.get('easyagenda/diario/db/2026-12-22_02-05.sql.gz')?.toString()).toBe('dados');
    expect(await b2.existe('easyagenda/diario/db/2026-12-22')).toBe(true);
  });

  it('tenta de novo quando o servidor de envio está ocupado, e desiste na terceira', async () => {
    const b2 = await conectarBackblaze('id', 'chave', base);
    falhasDeEnvio = 2;
    await b2.enviar('a.gz', Buffer.from('x'));
    expect(arquivos.has('a.gz')).toBe(true);
    falhasDeEnvio = 3;
    await expect(b2.enviar('b.gz', Buffer.from('x'))).rejects.toThrow(/503/);
  });

  it('explica a chave errada e a chave sem bucket', async () => {
    await expect(conectarBackblaze('id', 'errada', base)).rejects.toThrow(/401/);
    bucketDaChave = null;
    await expect(conectarBackblaze('id', 'chave', base)).rejects.toThrow(/restrita a um bucket/);
  });
});

describe('rotina do backup diário', () => {
  const env = {
    DATABASE_URL: 'postgresql://a:b@db/easyagenda',
    BACKUP_EVOLUTION_DATABASE_URL: 'postgresql://a:b@evo/evolution',
    BACKUP_B2_KEY_ID: 'id',
    BACKUP_B2_APPLICATION_KEY: 'chave',
    BACKUP_ALERTA_EMAIL: 'dono@exemplo.com',
  };
  let guardados: string[];
  let copiar: ReturnType<typeof vi.fn>;
  let conectar: ReturnType<typeof vi.fn>;
  const as = (iso: string) => new Date(iso);

  beforeEach(() => {
    vi.clearAllMocks();
    sendAlertaBackup.mockResolvedValue({ delivered: true, mode: 'smtp' });
    guardados = [];
    copiar = vi.fn(async () => Buffer.from('copia'));
    conectar = vi.fn(async () => ({
      existe: async (p: string) => guardados.some((n) => n.startsWith(p)),
      enviar: async (n: string) => { guardados.push(n); },
    }));
  });
  const criar = (e: Record<string, string | undefined> = env) => criarBackupDiario({ env: e, copiar, conectar } as never);

  it('espera as 2h de Brasília e faz uma cópia de cada banco por dia', async () => {
    const rodar = criar();
    await rodar(as('2026-12-22T04:05:00Z')); // 01:05
    expect(guardados).toEqual([]);
    await rodar(as('2026-12-22T05:05:00Z')); // 02:05
    expect(guardados).toEqual([
      'easyagenda/diario/db/2026-12-22_02-05.sql.gz',
      'easyagenda/diario/evolution-db/2026-12-22_02-05.sql.gz',
    ]);
    await rodar(as('2026-12-22T06:05:00Z'));
    expect(guardados).toHaveLength(2);
    await rodar(as('2026-12-23T05:05:00Z'));
    expect(guardados).toHaveLength(4);
  });

  it('depois de reiniciar, faz só o que falta no dia', async () => {
    guardados.push('easyagenda/diario/db/2026-12-22_02-05.sql.gz');
    await criar()(as('2026-12-22T18:05:00Z'));
    expect(guardados.slice(1)).toEqual(['easyagenda/diario/evolution-db/2026-12-22_15-05.sql.gz']);
  });

  it('a falha de um banco não impede o outro, avisa uma vez por dia e tenta de novo', async () => {
    const rodar = criar();
    copiar.mockImplementation(async (url: string) => { if (url.includes('@db/')) throw new Error('banco fora do ar'); return Buffer.from('x'); });
    await rodar(as('2026-12-22T05:05:00Z'));
    await rodar(as('2026-12-22T06:05:00Z'));
    expect(guardados).toEqual(['easyagenda/diario/evolution-db/2026-12-22_02-05.sql.gz']);
    expect(sendAlertaBackup).toHaveBeenCalledTimes(1);
    expect(sendAlertaBackup.mock.calls[0][0]).toMatchObject({ to: 'dono@exemplo.com', falhas: [expect.stringContaining('banco fora do ar')] });
    copiar.mockResolvedValue(Buffer.from('x'));
    await rodar(as('2026-12-22T07:05:00Z'));
    expect(guardados).toHaveLength(2);
  });

  it('avisa quando o Backblaze recusa, e o aviso que falha é tentado de novo', async () => {
    conectar.mockRejectedValue(new Error('401'));
    sendAlertaBackup.mockRejectedValueOnce(new Error('sem e-mail'));
    const rodar = criar();
    await expect(rodar(as('2026-12-22T05:05:00Z'))).resolves.toBeUndefined();
    await rodar(as('2026-12-22T06:05:00Z'));
    await rodar(as('2026-12-22T07:05:00Z'));
    expect(sendAlertaBackup).toHaveBeenCalledTimes(2);
  });

  it('sem as chaves não faz nada; sem o endereço do evolution-db copia só o db', async () => {
    await criar({ ...env, BACKUP_B2_APPLICATION_KEY: '' })(as('2026-12-22T05:05:00Z'));
    expect(conectar).not.toHaveBeenCalled();
    await criar({ ...env, BACKUP_EVOLUTION_DATABASE_URL: '' })(as('2026-12-22T05:05:00Z'));
    expect(guardados).toEqual(['easyagenda/diario/db/2026-12-22_02-05.sql.gz']);
  });
});
