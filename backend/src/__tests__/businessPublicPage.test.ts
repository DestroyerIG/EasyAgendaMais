import { describe, it, expect, vi, beforeEach } from 'vitest';
import { slugify, isValidSlug, businessPublicPageService } from '../modules/businessPublicPage/businessPublicPage.service.js';
import { businessPublicPageRepository } from '../modules/businessPublicPage/businessPublicPage.repository.js';
import { UpdatePublicPageSchema } from '../modules/businessPublicPage/businessPublicPage.types.js';

vi.mock('../modules/businessPublicPage/businessPublicPage.repository.js', () => ({
  businessPublicPageRepository: {
    findByBusinessId: vi.fn(),
    slugExists: vi.fn(),
    update: vi.fn(),
  },
}));

const gravarMock = vi.hoisted(() => vi.fn());

vi.mock('../modules/arquivos/arquivos.storage.js', () => ({ arquivosStorage: { gravar: gravarMock, remover: vi.fn() } }));

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('conteudo-da-imagem')]);

describe('slugify', () => {
  it('normaliza nome do negócio para um slug válido', () => {
    expect(slugify('Studio Aurora & Unhas')).toBe('studio-aurora-unhas');
  });

  it('remove acentos', () => {
    expect(slugify('Espaço Lumé Estética')).toBe('espaco-lume-estetica');
  });
});

describe('isValidSlug', () => {
  it('aceita apenas letras minúsculas, números e hífen', () => {
    expect(isValidSlug('studio-aurora')).toBe(true);
    expect(isValidSlug('Studio Aurora')).toBe(false);
    expect(isValidSlug('studio_aurora')).toBe(false);
    expect(isValidSlug('')).toBe(false);
  });
});

describe('UpdatePublicPageSchema — validação de formato da chave Pix por tipo', () => {
  const parse = (body: Record<string, unknown>) => UpdatePublicPageSchema.safeParse(body);

  it('aceita chaves válidas de cada tipo', () => {
    expect(parse({ pixKeyType: 'cpf', pixKey: '123.456.789-09' }).success).toBe(true);
    expect(parse({ pixKeyType: 'cnpj', pixKey: '34.865.261/0001-63' }).success).toBe(true);
    expect(parse({ pixKeyType: 'telefone', pixKey: '(83) 99999-0000' }).success).toBe(true);
    expect(parse({ pixKeyType: 'telefone', pixKey: '+55 (83) 99999-0000' }).success).toBe(true);
    expect(parse({ pixKeyType: 'telefone', pixKey: '8333334444' }).success).toBe(true);
    expect(parse({ pixKeyType: 'aleatoria', pixKey: '123e4567-e12b-12d1-a456-426655440000' }).success).toBe(true);
    expect(parse({ pixKeyType: 'email', pixKey: 'studio@aurora.com' }).success).toBe(true);
  });

  it('rejeita CPF e CNPJ com quantidade errada de dígitos', () => {
    expect(parse({ pixKeyType: 'cpf', pixKey: '1234567890' }).success).toBe(false);
    expect(parse({ pixKeyType: 'cpf', pixKey: '123456789012' }).success).toBe(false);
    expect(parse({ pixKeyType: 'cnpj', pixKey: '3486526100016' }).success).toBe(false);
    expect(parse({ pixKeyType: 'cnpj', pixKey: '348652610001634' }).success).toBe(false);
  });

  it('rejeita e-mail com mais de 77 caracteres antes de chegar ao gerador de payload', () => {
    const longEmail = `${'a'.repeat(70)}@exemplo.com`; // 82 caracteres
    const result = parse({ pixKeyType: 'email', pixKey: longEmail });
    expect(result.success).toBe(false);

    const exactly77 = `${'a'.repeat(65)}@exemplo.com`; // 77 caracteres
    expect(exactly77).toHaveLength(77);
    expect(parse({ pixKeyType: 'email', pixKey: exactly77 }).success).toBe(true);
  });

  it('rejeita e-mail, telefone e chave aleatória em formato inválido', () => {
    expect(parse({ pixKeyType: 'email', pixKey: 'sem-arroba.com' }).success).toBe(false);
    expect(parse({ pixKeyType: 'telefone', pixKey: '99999' }).success).toBe(false);
    expect(parse({ pixKeyType: 'telefone', pixKey: '(01) 99999-0000' }).success).toBe(false);
    expect(parse({ pixKeyType: 'aleatoria', pixKey: 'nao-e-um-uuid' }).success).toBe(false);
  });

  it('exige chave e tipo juntos', () => {
    expect(parse({ pixKey: 'studio@aurora.com' }).success).toBe(false);
    expect(parse({ pixKeyType: 'email' }).success).toBe(false);
    expect(parse({ slug: 'studio-aurora' }).success).toBe(true);
  });

  it('aceita até 6 fotos de galeria com URL válida', () => {
    const urls = Array.from({ length: 6 }, (_, i) => `https://x.com/foto-${i}.jpg`);
    expect(parse({ galleryPhotos: urls }).success).toBe(true);
    expect(parse({ galleryPhotos: [] }).success).toBe(true);
  });

  it('rejeita mais de 6 fotos de galeria ou URL inválida', () => {
    const tooMany = Array.from({ length: 7 }, (_, i) => `https://x.com/foto-${i}.jpg`);
    expect(parse({ galleryPhotos: tooMany }).success).toBe(false);
    expect(parse({ galleryPhotos: ['nao-e-uma-url'] }).success).toBe(false);
  });

  it('aceita um endereço de até 500 caracteres e rejeita além disso', () => {
    expect(parse({ address: 'Rua das Flores, 123 - Centro, Campina Grande - PB' }).success).toBe(true);
    expect(parse({ address: 'a'.repeat(500) }).success).toBe(true);
    expect(parse({ address: 'a'.repeat(501) }).success).toBe(false);
  });
});

describe('businessPublicPageService.checkSlugAvailability', () => {
  beforeEach(() => vi.clearAllMocks());

  it('retorna false para um slug em formato inválido, sem consultar o banco', async () => {
    const available = await businessPublicPageService.checkSlugAvailability('Studio Aurora', 'biz-1');
    expect(available).toBe(false);
    expect(businessPublicPageRepository.slugExists).not.toHaveBeenCalled();
  });

  it('retorna true quando o slug válido não está em uso por outro negócio', async () => {
    (businessPublicPageRepository.slugExists as ReturnType<typeof vi.fn>).mockResolvedValue(false);

    const available = await businessPublicPageService.checkSlugAvailability('studio-aurora', 'biz-1');

    expect(available).toBe(true);
    expect(businessPublicPageRepository.slugExists).toHaveBeenCalledWith('studio-aurora', 'biz-1');
  });

  it('retorna false quando o slug já está em uso por outro negócio', async () => {
    (businessPublicPageRepository.slugExists as ReturnType<typeof vi.fn>).mockResolvedValue(true);

    const available = await businessPublicPageService.checkSlugAvailability('studio-aurora', 'biz-1');

    expect(available).toBe(false);
  });
});

describe('businessPublicPageService.uploadImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gravarMock.mockResolvedValue(undefined);
    process.env.BACKEND_URL = 'https://api.site.test';
  });

  it('grava na área pública do disco e devolve o link servido pela API', async () => {
    const url = await businessPublicPageService.uploadImage('biz-1', { imageBase64: JPG.toString('base64'), contentType: 'image/jpeg' });

    expect(gravarMock).toHaveBeenCalledTimes(1);
    const [area, path, buffer] = gravarMock.mock.calls[0];
    expect(area).toBe('publico');
    expect(path).toMatch(/^biz-1\/[0-9a-f-]{36}\.jpg$/);
    expect(Buffer.compare(buffer, JPG)).toBe(0);
    expect(url).toBe(`https://api.site.test/api/v1/arquivos/publico/${path}`);
  });

  it('rejeita imagem maior que 4MB antes de gravar', async () => {
    const imageBase64 = Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64');

    await expect(
      businessPublicPageService.uploadImage('biz-1', { imageBase64, contentType: 'image/png' })
    ).rejects.toThrow('Imagem inválida ou maior que 4MB');
    expect(gravarMock).not.toHaveBeenCalled();
  });

  it('rejeita base64 vazio', async () => {
    await expect(
      businessPublicPageService.uploadImage('biz-1', { imageBase64: '', contentType: 'image/png' })
    ).rejects.toThrow('Imagem inválida ou maior que 4MB');
  });

  it('rejeita conteúdo que não é do tipo declarado', async () => {
    const html = Buffer.from('<svg onload=alert(1)>').toString('base64');
    await expect(
      businessPublicPageService.uploadImage('biz-1', { imageBase64: html, contentType: 'image/webp' })
    ).rejects.toThrow('O arquivo não é uma imagem JPG, PNG ou WebP válida');
    expect(gravarMock).not.toHaveBeenCalled();
  });

  it('sem BACKEND_URL em produção não grava nada', async () => {
    const antes = process.env.NODE_ENV;
    delete process.env.BACKEND_URL;
    process.env.NODE_ENV = 'production';
    try {
      await expect(
        businessPublicPageService.uploadImage('biz-1', { imageBase64: JPG.toString('base64'), contentType: 'image/jpeg' })
      ).rejects.toThrow(/BACKEND_URL/);
      expect(gravarMock).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = antes;
    }
  });
});

describe('UpdatePublicPageSchema — validação de formato da chave Pix por tipo', () => {
  const parse = (body: Record<string, unknown>) => UpdatePublicPageSchema.safeParse(body);

  it('aceita chaves válidas de cada tipo', () => {
    expect(parse({ pixKeyType: 'cpf', pixKey: '123.456.789-09' }).success).toBe(true);
    expect(parse({ pixKeyType: 'cnpj', pixKey: '34.865.261/0001-63' }).success).toBe(true);
    expect(parse({ pixKeyType: 'telefone', pixKey: '(83) 99999-0000' }).success).toBe(true);
    expect(parse({ pixKeyType: 'telefone', pixKey: '+55 (83) 99999-0000' }).success).toBe(true);
    expect(parse({ pixKeyType: 'telefone', pixKey: '8333334444' }).success).toBe(true);
    expect(parse({ pixKeyType: 'aleatoria', pixKey: '123e4567-e12b-12d1-a456-426655440000' }).success).toBe(true);
    expect(parse({ pixKeyType: 'email', pixKey: 'studio@aurora.com' }).success).toBe(true);
  });

  it('rejeita CPF e CNPJ com quantidade errada de dígitos', () => {
    expect(parse({ pixKeyType: 'cpf', pixKey: '1234567890' }).success).toBe(false);
    expect(parse({ pixKeyType: 'cpf', pixKey: '123456789012' }).success).toBe(false);
    expect(parse({ pixKeyType: 'cnpj', pixKey: '3486526100016' }).success).toBe(false);
    expect(parse({ pixKeyType: 'cnpj', pixKey: '348652610001634' }).success).toBe(false);
  });

  it('rejeita e-mail com mais de 77 caracteres antes de chegar ao gerador de payload', () => {
    const longEmail = `${'a'.repeat(70)}@exemplo.com`; // 82 caracteres
    const result = parse({ pixKeyType: 'email', pixKey: longEmail });
    expect(result.success).toBe(false);

    const exactly77 = `${'a'.repeat(65)}@exemplo.com`; // 77 caracteres
    expect(exactly77).toHaveLength(77);
    expect(parse({ pixKeyType: 'email', pixKey: exactly77 }).success).toBe(true);
  });

  it('rejeita e-mail, telefone e chave aleatória em formato inválido', () => {
    expect(parse({ pixKeyType: 'email', pixKey: 'sem-arroba.com' }).success).toBe(false);
    expect(parse({ pixKeyType: 'telefone', pixKey: '99999' }).success).toBe(false);
    expect(parse({ pixKeyType: 'telefone', pixKey: '(01) 99999-0000' }).success).toBe(false);
    expect(parse({ pixKeyType: 'aleatoria', pixKey: 'nao-e-um-uuid' }).success).toBe(false);
  });

  it('exige chave e tipo juntos', () => {
    expect(parse({ pixKey: 'studio@aurora.com' }).success).toBe(false);
    expect(parse({ pixKeyType: 'email' }).success).toBe(false);
    expect(parse({ slug: 'studio-aurora' }).success).toBe(true);
  });

  it('aceita até 6 fotos de galeria com URL válida', () => {
    const urls = Array.from({ length: 6 }, (_, i) => `https://x.com/foto-${i}.jpg`);
    expect(parse({ galleryPhotos: urls }).success).toBe(true);
    expect(parse({ galleryPhotos: [] }).success).toBe(true);
  });

  it('rejeita mais de 6 fotos de galeria ou URL inválida', () => {
    const tooMany = Array.from({ length: 7 }, (_, i) => `https://x.com/foto-${i}.jpg`);
    expect(parse({ galleryPhotos: tooMany }).success).toBe(false);
    expect(parse({ galleryPhotos: ['nao-e-uma-url'] }).success).toBe(false);
  });

  it('aceita um endereço de até 500 caracteres e rejeita além disso', () => {
    expect(parse({ address: 'Rua das Flores, 123 - Centro, Campina Grande - PB' }).success).toBe(true);
    expect(parse({ address: 'a'.repeat(500) }).success).toBe(true);
    expect(parse({ address: 'a'.repeat(501) }).success).toBe(false);
  });
});

describe('businessPublicPageService.checkSlugAvailability', () => {
  beforeEach(() => vi.clearAllMocks());

  it('retorna false para um slug em formato inválido, sem consultar o banco', async () => {
    const available = await businessPublicPageService.checkSlugAvailability('Studio Aurora', 'biz-1');
    expect(available).toBe(false);
    expect(businessPublicPageRepository.slugExists).not.toHaveBeenCalled();
  });

  it('retorna true quando o slug válido não está em uso por outro negócio', async () => {
    (businessPublicPageRepository.slugExists as ReturnType<typeof vi.fn>).mockResolvedValue(false);

    const available = await businessPublicPageService.checkSlugAvailability('studio-aurora', 'biz-1');

    expect(available).toBe(true);
    expect(businessPublicPageRepository.slugExists).toHaveBeenCalledWith('studio-aurora', 'biz-1');
  });

  it('retorna false quando o slug já está em uso por outro negócio', async () => {
    (businessPublicPageRepository.slugExists as ReturnType<typeof vi.fn>).mockResolvedValue(true);

    const available = await businessPublicPageService.checkSlugAvailability('studio-aurora', 'biz-1');

    expect(available).toBe(false);
  });
});

describe('UpdatePublicPageSchema — campos da página pública', () => {
  const parse = (body: Record<string, unknown>) => UpdatePublicPageSchema.safeParse(body);

  it('aceita só comodidades da lista', () => {
    expect(parse({ comodidades: ['wifi', 'cafe'] }).success).toBe(true);
    expect(parse({ comodidades: ['piscina'] }).success).toBe(false);
  });

  it('limita a apresentação a 500 caracteres', () => {
    expect(parse({ description: 'a'.repeat(500) }).success).toBe(true);
    expect(parse({ description: 'a'.repeat(501) }).success).toBe(false);
  });

  it('aceita remover a capa e recusa endereço que não é URL', () => {
    expect(parse({ coverUrl: null }).success).toBe(true);
    expect(parse({ coverUrl: 'capa.png' }).success).toBe(false);
  });

  it('exige booleano para mostrar a nota', () => {
    expect(parse({ mostrarNota: true }).success).toBe(true);
    expect(parse({ mostrarNota: 'sim' }).success).toBe(false);
  });
});
