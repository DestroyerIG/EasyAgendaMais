import { describe, it, expect, vi, beforeEach } from 'vitest';

const storage = vi.hoisted(() => ({ gravar: vi.fn(), remover: vi.fn() }));
const db = vi.hoisted(() => ({
  client: { count: vi.fn() },
  appointment: { findFirst: vi.fn() },
  clientPhoto: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
}));
vi.mock('../modules/arquivos/arquivos.storage.js', () => ({ arquivosStorage: storage }));
vi.mock('../config/prisma.js', () => ({ prisma: db }));
vi.mock('../services/scheduleSettingsService.js', () => ({
  getBusinessScheduleSettings: vi.fn().mockResolvedValue({ timezone: 'America/Sao_Paulo' }),
}));

const { clientPhotosService } = await import('../modules/clientPhotos/clientPhotos.service.js');
const { UploadPhotoSchema } = await import('../modules/clientPhotos/clientPhotos.types.js');

const C1 = '11111111-1111-4111-8111-111111111111';
const A1 = '22222222-2222-4222-8222-222222222222';
const P1 = '33333333-3333-4333-8333-333333333333';
// Primeiros bytes de verdade de cada formato: o tipo é conferido pelo conteúdo.
const comCabecalho = (cabecalho: number[] | string) => Buffer.concat([Buffer.from(cabecalho as never, 'latin1'), Buffer.alloc(1000, 1)]).toString('base64');
const JPG = comCabecalho([0xff, 0xd8, 0xff, 0xe0]);
const PNG = comCabecalho([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = comCabecalho('RIFF\0\0\0\0WEBP');
const small = PNG;

beforeEach(() => {
  vi.clearAllMocks();
  db.client.count.mockResolvedValue(1);
  process.env.BACKEND_URL = 'https://api.site.test';
  storage.gravar.mockResolvedValue(undefined);
  storage.remover.mockResolvedValue(undefined);
  db.clientPhoto.create.mockImplementation(async ({ data }) => ({ id: P1, ...data }));
});

describe('clientPhotosService', () => {
  it('schema rejeita tipo de imagem inválido', () => {
    expect(UploadPhotoSchema.safeParse({ imageBase64: small, contentType: 'image/gif' }).success).toBe(false);
    expect(UploadPhotoSchema.safeParse({ imageBase64: small, contentType: 'image/png' }).success).toBe(true);
  });
  it('6 MB decodificados -> ValidationError', async () => {
    const big = Buffer.alloc(6 * 1024 * 1024, 1).toString('base64');
    await expect(clientPhotosService.upload('b1', C1, { imageBase64: big, contentType: 'image/jpeg' }, 'u1'))
      .rejects.toMatchObject({ statusCode: 400, message: 'Imagem inválida ou maior que 5MB' });
    expect(storage.gravar).not.toHaveBeenCalled();
  });
  it('caminho começa com businessId/clientId/', async () => {
    await clientPhotosService.upload('b1', C1, { imageBase64: WEBP, contentType: 'image/webp' }, 'u1');
    expect(storage.gravar.mock.calls[0][0]).toBe('clientes');
    const path = storage.gravar.mock.calls[0][1] as string;
    expect(path.startsWith(`b1/${C1}/`)).toBe(true);
    expect(path.endsWith('.webp')).toBe(true);
  });
  it('appointmentId de outra cliente -> ValidationError', async () => {
    db.appointment.findFirst.mockResolvedValue(null);
    await expect(clientPhotosService.upload('b1', C1, { imageBase64: small, contentType: 'image/png', appointmentId: A1 }, 'u1'))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(db.appointment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: A1, businessId: 'b1', clientId: C1 } }));
  });
  it('appointmentId copia serviceName e takenAt', async () => {
    db.appointment.findFirst.mockResolvedValue({ date: new Date('2026-03-04T00:00:00Z'), service: { name: 'Corte' } });
    await clientPhotosService.upload('b1', C1, { imageBase64: small, contentType: 'image/png', appointmentId: A1 }, 'u1');
    const data = db.clientPhoto.create.mock.calls[0][0].data;
    expect(data.serviceName).toBe('Corte');
    expect(data.takenAt.toISOString().slice(0, 10)).toBe('2026-03-04');
  });
  it('cliente de outro negócio -> NotFound', async () => {
    db.client.count.mockResolvedValue(0);
    await expect(clientPhotosService.list('b1', C1)).rejects.toMatchObject({ statusCode: 404 });
  });
  it('arquivo que não é imagem (mesmo dizendo ser) -> ValidationError, nada gravado', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
    await expect(clientPhotosService.upload('b1', C1, { imageBase64: html, contentType: 'image/png' }, 'u1'))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(clientPhotosService.upload('b1', C1, { imageBase64: JPG, contentType: 'image/png' }, 'u1'))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(storage.gravar).not.toHaveBeenCalled();
  });
  it('falha ao salvar a linha apaga o arquivo gravado', async () => {
    db.clientPhoto.create.mockRejectedValue(new Error('db'));
    await expect(clientPhotosService.upload('b1', C1, { imageBase64: small, contentType: 'image/png' }, 'u1')).rejects.toThrow('db');
    expect(storage.remover).toHaveBeenCalledWith('clientes', storage.gravar.mock.calls[0][1]);
  });
  it('GET devolve link assinado de 10 minutos, servido pela API', async () => {
    db.clientPhoto.findMany.mockResolvedValue([{ id: P1, caption: 'x', serviceName: null, takenAt: new Date('2026-03-04T00:00:00Z'), storagePath: 'b1/c/1.jpg' }]);
    const r = await clientPhotosService.list('b1', C1);
    expect(r[0]).toMatchObject({ id: P1, takenAt: '2026-03-04' });
    const url = new URL(r[0].url as string);
    expect(url.origin + url.pathname).toBe('https://api.site.test/api/v1/arquivos/clientes/b1/c/1.jpg');
    const exp = Number(url.searchParams.get('exp'));
    expect(exp - Date.now() / 1000).toBeGreaterThan(590);
    expect(exp - Date.now() / 1000).toBeLessThanOrEqual(600);
    expect(url.searchParams.get('sig')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('DELETE de foto de outro negócio -> NotFound', async () => {
    db.clientPhoto.findFirst.mockResolvedValue(null);
    await expect(clientPhotosService.remove('b1', C1, P1)).rejects.toMatchObject({ statusCode: 404, message: 'Foto não encontrada' });
  });
  it('DELETE apaga a linha e depois o arquivo', async () => {
    db.clientPhoto.findFirst.mockResolvedValue({ id: P1, storagePath: 'b1/c/1.jpg' });
    await clientPhotosService.remove('b1', C1, P1);
    expect(db.clientPhoto.delete).toHaveBeenCalledWith({ where: { id: P1 } });
    expect(storage.remover).toHaveBeenCalledWith('clientes', 'b1/c/1.jpg');
    expect(db.clientPhoto.delete.mock.invocationCallOrder[0]).toBeLessThan(storage.remover.mock.invocationCallOrder[0]);
  });
});
