/**
 * Dados estruturados (schema.org) da página inicial: dizem ao Google quem é a empresa
 * (nome, site e logo), qual é o site e qual é o software, e trazem as dúvidas frequentes
 * que aparecem na própria página.
 */
export interface PerguntaFrequente {
  question: string;
  answer: string;
}

export function dadosEstruturadosHome({
  siteUrl,
  logoUrl,
  descricao,
  faq,
}: {
  siteUrl: string;
  logoUrl: string;
  descricao: string;
  faq: PerguntaFrequente[];
}) {
  const base = siteUrl.replace(/\/+$/, '');
  const organizacaoId = `${base}/#organizacao`;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organizacaoId,
        name: 'EasyAgenda+',
        url: base,
        logo: logoUrl,
      },
      {
        '@type': 'WebSite',
        '@id': `${base}/#site`,
        name: 'EasyAgenda+',
        url: base,
        inLanguage: 'pt-BR',
        publisher: { '@id': organizacaoId },
      },
      {
        '@type': 'SoftwareApplication',
        name: 'EasyAgenda+',
        url: base,
        description: descricao,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'pt-BR',
        publisher: { '@id': organizacaoId },
      },
      {
        '@type': 'FAQPage',
        mainEntity: faq.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      },
    ],
  };
}
