import { randomUUID } from 'node:crypto';
import { ConflictError, ValidationError } from '../../utils/errors.js';
import { EXTENSAO, tipoPelosBytes, urlPublica } from '../arquivos/arquivos.rules.js';
import { arquivosStorage } from '../arquivos/arquivos.storage.js';
import { normalizarInstagram } from '../../services/whatsapp/whatsappMenu.js';
import { businessPublicPageRepository } from './businessPublicPage.repository.js';
import type { PublicPageSettings, UpdatePublicPageInput, UploadImageInput } from './businessPublicPage.types.js';

// Fotos públicas (logo, capa, galeria, foto da profissional) na área 'publico' do disco do servidor.
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export const slugify = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');

export const isValidSlug = (value: string): boolean => /^[a-z0-9-]+$/.test(value) && value.length >= 3;

export const businessPublicPageService = {
  async get(businessId: string): Promise<PublicPageSettings> {
    const settings = await businessPublicPageRepository.findByBusinessId(businessId);
    if (!settings) throw new ValidationError('Negócio não encontrado');
    return settings;
  },

  async update(businessId: string, data: UpdatePublicPageInput): Promise<PublicPageSettings> {
    if (data.slug) {
      if (!isValidSlug(data.slug)) {
        throw new ValidationError('Slug inválido', ['Use apenas letras minúsculas, números e hífen']);
      }
      const taken = await businessPublicPageRepository.slugExists(data.slug, businessId);
      if (taken) throw new ConflictError('Este link já está em uso por outro negócio');
    }

    if (data.botCobraSinal === true) {
      const current = await businessPublicPageRepository.findByBusinessId(businessId);
      if (!data.pixKey && !current?.pixKey) {
        throw new ValidationError('Cadastre a chave Pix antes de ligar a cobrança do sinal pelo robô');
      }
      const pct = data.sinalPadraoPct ?? current?.sinalPadraoPct ?? null;
      if (!pct || pct <= 0) throw new ValidationError('Informe a porcentagem do sinal geral');
    }

    const dados = data.instagramHandle === undefined
      ? data
      : { ...data, instagramHandle: normalizarInstagram(data.instagramHandle ?? '') };
    return businessPublicPageRepository.update(businessId, dados);
  },

  async checkSlugAvailability(slug: string, businessId: string): Promise<boolean> {
    if (!isValidSlug(slug)) return false;
    const taken = await businessPublicPageRepository.slugExists(slug, businessId);
    return !taken;
  },

  async uploadImage(businessId: string, input: UploadImageInput): Promise<string> {
    const buffer = Buffer.from(input.imageBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new ValidationError('Imagem inválida ou maior que 4MB');
    }

    if (tipoPelosBytes(buffer) !== input.contentType) {
      throw new ValidationError('O arquivo não é uma imagem JPG, PNG ou WebP válida');
    }

    const path = `${businessId}/${randomUUID()}.${EXTENSAO[input.contentType]}`;
    const url = urlPublica(path); // antes de gravar: sem base configurada, nada fica no disco
    await arquivosStorage.gravar('publico', path, buffer);
    return url;
  },
};
