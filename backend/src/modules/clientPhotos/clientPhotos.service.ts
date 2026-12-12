import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { EXTENSAO, tipoPelosBytes, urlAssinada } from '../arquivos/arquivos.rules.js';
import { arquivosStorage } from '../arquivos/arquivos.storage.js';
import { getBusinessScheduleSettings } from '../../services/scheduleSettingsService.js';
import { todayInTimezone } from '../../utils/businessDate.js';
import type { ClientPhotoDto, UploadPhotoInput } from './clientPhotos.types.js';

// Área PRIVADA (LGPD): só links assinados de curta duração chegam ao navegador.
const MAX_BYTES = 5 * 1024 * 1024;

const ymd = (d: Date): string => d.toISOString().slice(0, 10);

const assertClient = async (businessId: string, clientId: string): Promise<void> => {
  if ((await prisma.client.count({ where: { id: clientId, businessId } })) === 0) throw new NotFoundError('Cliente');
};

const toDto = (p: { id: string; caption: string | null; serviceName: string | null; takenAt: Date }, url: string | null): ClientPhotoDto => ({
  id: p.id, url, caption: p.caption, serviceName: p.serviceName, takenAt: ymd(p.takenAt),
});

export const clientPhotosService = {
  async list(businessId: string, clientId: string): Promise<ClientPhotoDto[]> {
    await assertClient(businessId, clientId);
    const rows = await prisma.clientPhoto.findMany({
      where: { businessId, clientId },
      orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((r) => toDto(r, urlAssinada(r.storagePath)));
  },

  async upload(businessId: string, clientId: string, input: UploadPhotoInput, userId?: string): Promise<ClientPhotoDto> {
    await assertClient(businessId, clientId);
    const buffer = Buffer.from(input.imageBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_BYTES) throw new ValidationError('Imagem inválida ou maior que 5MB');
    if (tipoPelosBytes(buffer) !== input.contentType) throw new ValidationError('O arquivo não é uma imagem JPG, PNG ou WebP válida');

    let serviceName: string | null = null;
    let takenAt: Date;
    if (input.appointmentId) {
      const appt = await prisma.appointment.findFirst({
        where: { id: input.appointmentId, businessId, clientId },
        select: { date: true, service: { select: { name: true } } },
      });
      if (!appt) throw new ValidationError('Agendamento inválido para esta cliente');
      serviceName = appt.service.name;
      takenAt = appt.date;
    } else {
      const { timezone } = await getBusinessScheduleSettings(businessId);
      takenAt = new Date(`${input.takenAt ?? todayInTimezone(timezone)}T00:00:00.000Z`);
    }

    const path = `${businessId}/${clientId}/${randomUUID()}.${EXTENSAO[input.contentType]}`;
    const link = urlAssinada(path); // antes de gravar: sem base configurada, nada fica no disco
    await arquivosStorage.gravar('clientes', path, buffer);

    let row;
    try {
      row = await prisma.clientPhoto.create({
        data: { businessId, clientId, appointmentId: input.appointmentId ?? null, serviceName, caption: input.caption || null, storagePath: path, takenAt, createdBy: userId ?? null },
      });
    } catch (e) {
      await arquivosStorage.remover('clientes', path).catch(() => undefined);
      throw e;
    }
    return toDto(row, link);
  },

  async remove(businessId: string, clientId: string, photoId: string): Promise<void> {
    const photo = await prisma.clientPhoto.findFirst({ where: { id: photoId, businessId, clientId } });
    if (!photo) throw new NotFoundError('Foto');
    // Primeiro o registro: se o disco falhar depois, sobra um arquivo sem link, nunca um link sem arquivo.
    await prisma.clientPhoto.delete({ where: { id: photo.id } });
    await arquivosStorage.remover('clientes', photo.storagePath).catch(() => undefined);
  },
};
