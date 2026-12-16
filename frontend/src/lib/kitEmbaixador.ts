/** Kit de divulgação do embaixador: textos com o link e o código da pessoa e artes iguais para todos. */

export interface DadosDoKit {
  link: string;
  codigo: string;
  /** Percentual de desconto do indicado. Vem da API, que é quem manda no valor. */
  desconto: number;
}

export interface TextoDoKit {
  id: 'whatsapp' | 'post' | 'story';
  titulo: string;
  texto: string;
}

// Os textos dizem que a pessoa é do programa: quem recebe precisa saber que há uma parceria.
export function textosDoKit({ link, codigo, desconto }: DadosDoKit): TextoDoKit[] {
  return [
    {
      id: 'whatsapp',
      titulo: 'Mensagem para WhatsApp',
      texto:
        'Oi! Faço parte do programa de embaixadores do EasyAgenda+, um sistema de agenda online para negócios de beleza. ' +
        'A cliente marca sozinha pela sua página, o WhatsApp confirma e lembra o horário, e o caixa fica organizado.\n\n' +
        `Entrando pelo meu link, você ganha ${desconto}% de desconto na primeira mensalidade dos planos Solo e Equipe:\n${link}`,
    },
    {
      id: 'post',
      titulo: 'Legenda para post',
      texto:
        'Agenda no caderno, horário perdido na conversa e cliente que esquece? O EasyAgenda+ junta a agenda online, ' +
        'os lembretes pelo WhatsApp e o caixa num lugar só. Serve para barbearia, salão, nail, cílios e estética.\n\n' +
        `Faço parte do programa de embaixadores: use o código ${codigo} no cadastro e ganhe ${desconto}% de desconto na ` +
        'primeira mensalidade dos planos Solo e Equipe.\n\n#parceria #agendaonline #beleza',
    },
    {
      id: 'story',
      titulo: 'Texto para story',
      texto:
        `Com o meu código ${codigo} você ganha ${desconto}% de desconto na primeira mensalidade do EasyAgenda+ ` +
        '(planos Solo e Equipe). O link está aqui no story. #parceria',
    },
  ];
}

export interface ArteDoKit {
  /** Caminho em /public. */
  arquivo: string;
  titulo: string;
  formato: 'Post' | 'Story';
}

/** Fonte das artes: docs/design/embaixadores-artes. O desconto está escrito nelas. */
export const ARTES: readonly ArteDoKit[] = [
  { arquivo: '/embaixadores/post-agenda.png', titulo: 'Agenda online', formato: 'Post' },
  { arquivo: '/embaixadores/post-whatsapp.png', titulo: 'Robô do WhatsApp', formato: 'Post' },
  { arquivo: '/embaixadores/post-caixa.png', titulo: 'Comanda e caixa', formato: 'Post' },
  { arquivo: '/embaixadores/post-segmentos.png', titulo: 'Para quem é', formato: 'Post' },
  { arquivo: '/embaixadores/story-apresentacao.png', titulo: 'Apresentação', formato: 'Story' },
  { arquivo: '/embaixadores/story-desconto.png', titulo: 'Desconto na primeira mensalidade', formato: 'Story' },
];
