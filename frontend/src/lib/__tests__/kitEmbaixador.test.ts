import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARTES, textosDoKit } from '../kitEmbaixador';

const textos = textosDoKit({ link: 'https://site.test/?ref=ana', codigo: 'ana', desconto: 25 });

describe('textos do kit', () => {
  it('WhatsApp, post e story', () => expect(textos.map((t) => t.id)).toEqual(['whatsapp', 'post', 'story']));

  it('levam a indicação e o desconto recebido, sem preço', () => {
    for (const { texto } of textos) {
      expect(texto).toMatch(/ref=ana|código ana/i);
      expect(texto).toContain('25%');
      expect(texto).not.toContain('30%');
      expect(texto).not.toContain('R$');
      expect(texto).toContain('Solo e Equipe');
    }
  });

  it('o do WhatsApp tem o link, e o do post tem o código, porque link em legenda não abre', () => {
    expect(textos[0].texto).toContain('https://site.test/?ref=ana');
    expect(textos[1].texto).toMatch(/código ana/i);
  });
});

describe('artes do kit', () => {
  it('são 4 posts e 2 stories', () => {
    expect(ARTES.filter((a) => a.formato === 'Post')).toHaveLength(4);
    expect(ARTES.filter((a) => a.formato === 'Story')).toHaveLength(2);
  });

  it.each(ARTES.map((a) => a.arquivo))('%s existe', (arquivo) => {
    expect(existsSync(path.join(process.cwd(), 'public', arquivo))).toBe(true);
  });
});
