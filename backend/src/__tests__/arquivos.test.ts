import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, mkdir, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import supertest from 'supertest';
import {
  assinaturaValida, caminhoValido, tipoPelosBytes, urlAssinada, urlPublica,
} from '../modules/arquivos/arquivos.rules.js';
import { arquivosStorage, noDisco } from '../modules/arquivos/arquivos.storage.js';
import arquivosRoutes from '../modules/arquivos/arquivos.routes.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('resto')]);
const B = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';

let pasta: string;
const app = express();
app.use('/api/v1/arquivos', arquivosRoutes);
const request = supertest(app);

beforeAll(async () => {
  pasta = await mkdtemp(path.join(os.tmpdir(), 'arquivos-'));
  process.env.UPLOAD_DIR = pasta;
});
afterAll(async () => {
  delete process.env.UPLOAD_DIR;
  await rm(pasta, { recursive: true, force: true });
});
beforeEach(() => {
  process.env.BACKEND_URL = 'https://api.site.test';
  delete process.env.ARQUIVOS_URL_BASE;
});

describe('regras dos arquivos', () => {
  it('aceita os caminhos que o app gera e os antigos do Supabase', () => {
    expect(caminhoValido(`${B}/${C}/${C}.jpg`)).toBe(true);
    expect(caminhoValido(`${B}/1712345678901-abc123.webp`)).toBe(true);
  });

  it.each([
    '../segredo.jpg', `${B}/../../etc/passwd.png`, `${B}/./x.png`, '/abs.png', `${B}//x.png`,
    `${B}/foto.svg`, `${B}/foto.html`, `${B}/foto`, `${B}/fo to.png`, `${B}/x.png%00`, '',
  ])('recusa %j', (caminho) => {
    expect(caminhoValido(caminho)).toBe(false);
  });

  it('reconhece o tipo pelos bytes, não pelo que foi declarado', () => {
    expect(tipoPelosBytes(Buffer.from([0xff, 0xd8, 0xff, 0xdb]))).toBe('image/jpeg');
    expect(tipoPelosBytes(PNG)).toBe('image/png');
    expect(tipoPelosBytes(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'))).toBe('image/webp');
    expect(tipoPelosBytes(Buffer.from('<html>'))).toBeNull();
    expect(tipoPelosBytes(Buffer.from('GIF89a'))).toBeNull();
  });

  it('links públicos e assinados usam BACKEND_URL, ou ARQUIVOS_URL_BASE quando definida', () => {
    expect(urlPublica(`${B}/a.png`)).toBe(`https://api.site.test/api/v1/arquivos/publico/${B}/a.png`);
    process.env.ARQUIVOS_URL_BASE = 'https://fotos.site.test/';
    expect(urlAssinada(`${B}/a.png`)).toMatch(new RegExp(`^https://fotos\\.site\\.test/clientes/${B}/a\\.png\\?exp=\\d+&sig=`));
  });

  it('assinatura: só vale para o mesmo caminho e dentro do prazo', () => {
    const agora = Date.UTC(2026, 11, 12, 12);
    const url = new URL(urlAssinada(`${B}/a.png`, agora));
    const exp = url.searchParams.get('exp');
    const sig = url.searchParams.get('sig');
    expect(assinaturaValida(`${B}/a.png`, exp, sig, agora)).toBe(true);
    expect(assinaturaValida(`${B}/b.png`, exp, sig, agora)).toBe(false);
    expect(assinaturaValida(`${B}/a.png`, String(Number(exp) + 1), sig, agora)).toBe(false);
    expect(assinaturaValida(`${B}/a.png`, exp, sig, agora + 601_000)).toBe(false);
    expect(assinaturaValida(`${B}/a.png`, exp, undefined, agora)).toBe(false);
    expect(assinaturaValida(`${B}/a.png`, ['1'], sig, agora)).toBe(false);
  });
});

describe('disco', () => {
  it('grava em UPLOAD_DIR/<área>/<caminho>, sem sobrar temporário, e remove', async () => {
    await arquivosStorage.gravar('clientes', `${B}/${C}/x.png`, PNG);
    const destino = path.join(pasta, 'clientes', B, C, 'x.png');
    expect(Buffer.compare(await readFile(destino), PNG)).toBe(0);
    expect(await readdir(path.dirname(destino))).toEqual(['x.png']);
    await arquivosStorage.remover('clientes', `${B}/${C}/x.png`);
    await arquivosStorage.remover('clientes', `${B}/${C}/x.png`); // de novo: não é erro
    expect(await readdir(path.dirname(destino))).toEqual([]);
  });

  it('não sai da pasta da área', () => {
    expect(() => noDisco('publico', '../clientes/x.png')).toThrow();
  });
});

describe('GET /api/v1/arquivos', () => {
  beforeAll(async () => {
    await mkdir(path.join(pasta, 'publico', B), { recursive: true });
    await writeFile(path.join(pasta, 'publico', B, 'logo.png'), PNG);
    await mkdir(path.join(pasta, 'clientes', B, C), { recursive: true });
    await writeFile(path.join(pasta, 'clientes', B, C, 'f.png'), PNG);
  });

  it('foto pública: tipo fixo pela extensão, nosniff e cache longo', async () => {
    const res = await request.get(`/api/v1/arquivos/publico/${B}/logo.png`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['cache-control']).toContain('immutable');
    expect(Buffer.compare(res.body as Buffer, PNG)).toBe(0);
  });

  it('pública que não existe, ou caminho inválido: 404', async () => {
    expect((await request.get(`/api/v1/arquivos/publico/${B}/nao-existe.png`)).status).toBe(404);
    expect((await request.get(`/api/v1/arquivos/publico/${B}/..%2F..%2Fclientes%2F${B}%2F${C}%2Ff.png`)).status).toBe(404);
    expect((await request.get('/api/v1/arquivos/publico/x.txt')).status).toBe(404);
  });

  it('a área pública não alcança as fotos de clientes', async () => {
    expect((await request.get(`/api/v1/arquivos/publico/../clientes/${B}/${C}/f.png`)).status).toBe(404);
  });

  it('foto de cliente: com o link assinado entra; sem ele, vencido ou de outra foto, 404', async () => {
    const assinado = new URL(urlAssinada(`${B}/${C}/f.png`));
    const ok = await request.get(`/api/v1/arquivos/clientes/${B}/${C}/f.png${assinado.search}`);
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toBe('private, max-age=600');

    expect((await request.get(`/api/v1/arquivos/clientes/${B}/${C}/f.png`)).status).toBe(404);
    const outro = new URL(urlAssinada(`${B}/${C}/outra.png`));
    expect((await request.get(`/api/v1/arquivos/clientes/${B}/${C}/f.png${outro.search}`)).status).toBe(404);
    const vencido = new URL(urlAssinada(`${B}/${C}/f.png`, Date.now() - 700_000));
    expect((await request.get(`/api/v1/arquivos/clientes/${B}/${C}/f.png${vencido.search}`)).status).toBe(404);
  });
});
