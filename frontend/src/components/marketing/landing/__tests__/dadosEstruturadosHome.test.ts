import { describe, expect, it } from 'vitest';
import { dadosEstruturadosHome } from '../dadosEstruturadosHome';

const entrada = {
  siteUrl: 'https://www.easyagendamais.com.br/',
  logoUrl: 'https://www.easyagendamais.com.br/_next/static/media/logo.png',
  descricao: 'Agenda online para negócios de beleza.',
  faq: [{ question: 'Como funciona o teste grátis?', answer: '7 dias sem cartão.' }],
};

describe('dadosEstruturadosHome', () => {
  const dados = dadosEstruturadosHome(entrada);
  const porTipo = (tipo: string) => dados['@graph'].find((no) => no['@type'] === tipo) as Record<string, unknown>;

  it('descreve a empresa com nome, site sem barra final e logo', () => {
    const org = porTipo('Organization');
    expect(org.name).toBe('EasyAgenda+');
    expect(org.url).toBe('https://www.easyagendamais.com.br');
    expect(org.logo).toBe(entrada.logoUrl);
  });

  it('liga o site e o software à empresa', () => {
    const org = porTipo('Organization');
    expect(porTipo('WebSite').publisher).toEqual({ '@id': org['@id'] });
    expect(porTipo('SoftwareApplication').publisher).toEqual({ '@id': org['@id'] });
    expect(porTipo('SoftwareApplication').description).toBe(entrada.descricao);
  });

  it('traz as dúvidas frequentes da página', () => {
    const faq = porTipo('FAQPage');
    expect(faq.mainEntity).toEqual([
      {
        '@type': 'Question',
        name: 'Como funciona o teste grátis?',
        acceptedAnswer: { '@type': 'Answer', text: '7 dias sem cartão.' },
      },
    ]);
  });
});
