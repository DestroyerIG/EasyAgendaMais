import type { ConteudoSegmento } from './tipos';

// Textos das páginas de venda por segmento. Tudo aqui precisa ser verdade no produto:
// comissões, acesso individual, clube e pacotes só nos planos Equipe e Salão; salão-parceiro
// só no Salão (sob consulta). O teste promessasProibidas.test.ts barra frases que o sistema não cumpre.

const RESPOSTA_SINAL_NA_CONTA =
  'Sim, o pagamento via Pix cai instantaneamente na chave cadastrada no seu banco de preferência. Não retemos o valor nem cobramos porcentagem sobre o sinal.';

const RESPOSTA_SINAL_NAO_PAGO =
  'O horário fica reservado pelo prazo que você escolher: 15, 30 ou 60 minutos. Você confirma o Pix no painel; se o pagamento não for confirmado nesse prazo, o horário volta a ficar livre na sua agenda.';

const SOLUCAO_SINAL = {
  solutionLabel: 'Solução: Sinal via Pix no agendamento',
  solutionText:
    'Você define o percentual do sinal em cada serviço. Quem agenda pelo seu link paga antes, e o dinheiro cai direto na sua conta, sem intermediação.',
};

const GALERIA_PADRAO = {
  eyebrow: 'Galeria na sua página',
  subtitle: 'O cliente vê seus serviços e preços na sua página e agenda logo abaixo.',
  selo: 'Galeria em destaque na sua página',
};

export const NAIL_DESIGNERS: ConteudoSegmento = {
  caminho: '/nail-designers',
  segmento: 'unhas',
  seo: {
    title: 'Sistema de agendamento para manicure e nail designer | EasyAgenda+',
    description:
      'Agenda online, sinal via Pix e lembrete de manutenção para manicures e nail designers que atendem em mesa própria ou espaço individual.',
    keywords: ['agenda para manicure', 'agendamento online nail designer', 'sistema para esmalteria', 'sinal via Pix manicure'],
  },
  hero: {
    selo: 'Exclusivo para Manicures & Nail Designers',
    tituloAntes: 'Pare de responder',
    destaque: '“tem horário amanhã?”',
    tituloDepois: ' no direct.',
    subtitulo:
      'Sua cliente agenda sozinha pelo link da bio, paga o sinal no Pix e recebe o lembrete da manutenção no WhatsApp antes de quebrar o alongamento.',
  },
  dores: {
    eyebrow: 'Soluções pensadas na mesa',
    title: 'A rotina de uma Nail Designer não pode depender da sorte',
    subtitle: 'Veja como o EasyAgenda+ resolve as três maiores dores de quem trabalha horas com motor, cabine e lixa na mão.',
    itens: [
      {
        icone: 'person_off',
        tag: 'Dor 01: Faltas de última hora',
        title: 'Mesa vazia e horário de sábado perdido',
        description:
          'A cliente avisa que não vai 15 minutos antes ou simplesmente não aparece, jogando fora horas de faturamento que não voltam mais.',
        solutionLabel: 'Solução: Sinal via Pix obrigatório',
        solutionText:
          'Quem agenda pelo seu link paga um sinal no Pix, no percentual que você define em cada serviço. O dinheiro cai direto na sua conta, sem intermediação.',
      },
      {
        icone: 'alarm',
        tag: 'Dor 02: Manutenção esquecida',
        title: 'Alongamento que quebra e cliente insatisfeita',
        description:
          'A cliente esquece a data, ultrapassa o prazo com a unha crescendo descompensada e chega querendo milagre na mesa.',
        solutionLabel: 'Solução: Hora de voltar',
        solutionText:
          'Você liga a automação e define o prazo (21 dias por padrão, ou o intervalo de cada cliente). Quando chega a hora, a cliente recebe no WhatsApp o convite para a manutenção, antes de haver quebra.',
      },
      {
        icone: 'speaker_notes_off',
        tag: 'Dor 03: Directs incessantes',
        title: 'Parar de lixar para responder valores e horários',
        description:
          'Você com pó na luva tendo que parar o atendimento pra avisar que não tem vaga quinta às 18h, perdendo foco e tempo.',
        solutionLabel: 'Solução: Link com horários em tempo real',
        solutionText:
          'Cole seu link no Instagram e no WhatsApp. A cliente clica, vê só as brechas livres, escolhe o serviço e agenda em segundos.',
      },
    ],
  },
  galeria: {
    eyebrow: 'Galeria na sua página',
    title: 'Sua vitrine de unhas na mesma página do agendamento',
    subtitle: 'A cliente vê seus trabalhos na sua página e agenda o serviço logo abaixo.',
    selo: 'Galeria em destaque na sua página',
    itens: [
      {
        photo: '/images/nail-gallery-1.jpg',
        alt: 'Blindagem Diamante com Banho de Gel',
        duration: '1h de duração',
        title: 'Blindagem Diamante com Banho de Gel',
        price: 90,
      },
      {
        photo: '/images/nail-gallery-2.jpg',
        alt: 'Manutenção com Esmaltação em Gel Nude Chic',
        duration: '1h 30m de duração',
        title: 'Manutenção com Esmaltação em Gel Nude Chic',
        price: 120,
      },
      {
        photo: '/images/nail-gallery-3.jpg',
        alt: 'Nail Art Minimalista com Linhas Geométricas',
        duration: '2h 15m de duração',
        title: 'Nail Art Minimalista com Linhas Geométricas',
        price: 150,
      },
    ],
  },
  planos: {
    recomendacao: 'Recomendado pra quem atende sozinha: comece pelo plano Solo',
    title: 'O plano sob medida pra quem atende em mesa própria',
    subtitle: 'No plano mensal, sem fidelidade. E sem taxas ocultas. Só o que você precisa pra focar no seu trabalho de mesa.',
  },
  faq: {
    title: 'Perguntas comuns das Nail Designers',
    subtitle: 'Respostas diretas sobre como a plataforma funciona na sua rotina de mesa.',
    itens: [
      { question: 'E se a cliente não pagar o sinal?', answer: RESPOSTA_SINAL_NAO_PAGO },
      {
        question: 'Atendo a domicílio, funciona para mim?',
        answer:
          'Funciona para organizar a agenda, o sinal e os lembretes. Ainda não há taxa de deslocamento nem intervalo automático entre endereços: por enquanto, inclua o tempo de deslocamento na duração do serviço.',
      },
      {
        question: 'Preciso de computador na bancada?',
        answer:
          'Não. O EasyAgenda+ foi feito para usar no celular com uma mão só. Você confirma horários e consulta dados de clientes entre uma secagem e outra.',
      },
      { question: 'O dinheiro do sinal cai na minha conta na hora?', answer: RESPOSTA_SINAL_NA_CONTA },
    ],
  },
  ctaFinal: {
    eyebrow: 'Chega de sobrecarga',
    title: 'Sua bancada cheia e seus fins de semana livres de mensagens no direct.',
    text: 'Deixe que o EasyAgenda+ cuide da recepção, dos sinais e dos lembretes pra você se dedicar à arte de transformar unhas.',
  },
};

export const BARBEARIA: ConteudoSegmento = {
  caminho: '/barbearia',
  segmento: 'barbearia',
  seo: {
    title: 'Sistema de agendamento para barbearia | EasyAgenda+',
    description:
      'Agenda online para barbearia: o cliente escolhe o barbeiro e o horário pelo link, paga o sinal no Pix e recebe lembrete no WhatsApp. Comissões da equipe e 7 dias grátis sem cartão.',
    keywords: [
      'sistema para barbearia',
      'agendamento online barbearia',
      'agenda para barbeiro',
      'app de agendamento barbearia',
      'comissão de barbeiro',
    ],
  },
  hero: {
    selo: 'Feito para barbearias e barbeiros',
    tituloAntes: 'Cadeira cheia sem parar o corte pra responder',
    destaque: '“tem horário hoje?”',
    tituloDepois: '',
    subtitulo:
      'O cliente agenda sozinho pelo link, escolhe o barbeiro e o horário, paga o sinal no Pix e recebe o lembrete no WhatsApp.',
  },
  dores: {
    eyebrow: 'Soluções pensadas na cadeira',
    title: 'Barbearia lotada não pode depender de mensagem no direct',
    subtitle: 'Veja como o EasyAgenda+ resolve três dores de quem passa o dia com a máquina na mão.',
    itens: [
      {
        icone: 'person_off',
        tag: 'Dor 01: Cliente que não aparece',
        title: 'Horário de sábado perdido com falta',
        description:
          'O cliente marca o horário mais disputado da semana, não aparece e a cadeira fica parada enquanto outros queriam a vaga.',
        ...SOLUCAO_SINAL,
      },
      {
        icone: 'event_repeat',
        tag: 'Dor 02: Cliente que some depois do corte',
        title: 'O degradê cresce e o cliente vai pra outra barbearia',
        description:
          'Sem um lembrete na hora certa, o cliente deixa passar o tempo do corte e acaba sentando na cadeira de quem respondeu primeiro.',
        solutionLabel: 'Solução: Hora de voltar',
        solutionText:
          'Você liga a automação e define o prazo: o intervalo de cada cliente ou um número fixo de dias. Na hora certa, ele recebe no WhatsApp o convite para agendar de novo.',
      },
      {
        icone: 'groups',
        tag: 'Dor 03: Fechamento da equipe',
        title: 'Comissão dos barbeiros calculada no caderno',
        description:
          'No fim do mês, alguém precisa somar corte por corte de cada barbeiro, separar Pix, cartão e dinheiro e torcer para a conta bater.',
        solutionLabel: 'Solução: Caixa e comissões',
        solutionText:
          'O caixa separa Pix, cartão e dinheiro, e a comissão de cada barbeiro sai calculada pelas regras da casa. Comissões nos planos Equipe e Salão.',
      },
    ],
  },
  galeria: {
    ...GALERIA_PADRAO,
    title: 'Seus cortes e preços na mesma página do agendamento',
    itens: [
      {
        photo: '/images/segmentos/barbearia-1.webp',
        alt: 'Barbeiro fazendo corte degradê com máquina em cliente na barbearia',
        duration: '40m de duração',
        title: 'Corte Degradê',
        price: 55,
      },
      {
        photo: '/images/segmentos/barbearia-2.webp',
        alt: 'Barbeiro aparando a barba de cliente com máquina',
        duration: '45m de duração',
        title: 'Corte Degradê & Barba',
        price: 85,
      },
      {
        photo: '/images/segmentos/barbearia-3.webp',
        alt: 'Barbeiro fazendo barba com navalha e toalha quente em cliente reclinado',
        duration: '30m de duração',
        title: 'Barba com Toalha Quente',
        price: 40,
      },
    ],
  },
  planos: {
    recomendacao: 'Barbeiro sozinho? Comece pelo Solo. Com até 5 barbeiros, o Equipe inclui comissões.',
    title: 'O plano certo para o tamanho da sua barbearia',
    subtitle: 'No plano mensal, sem fidelidade. E sem taxas ocultas. Do barbeiro autônomo à barbearia com equipe.',
  },
  faq: {
    title: 'Perguntas comuns de barbearias',
    subtitle: 'Respostas diretas sobre como a plataforma funciona no dia a dia da barbearia.',
    itens: [
      {
        question: 'O cliente consegue escolher o barbeiro?',
        answer:
          'Sim. Na sua página de agendamento o cliente escolhe o serviço, o barbeiro e um horário livre na agenda dele.',
      },
      {
        question: 'Funciona com o WhatsApp que a barbearia já usa?',
        answer:
          'Sim. Você conecta o número da barbearia lendo um QR code no painel, sem precisar comprar outro chip nem mudar de número.',
      },
      {
        question: 'Cada barbeiro vê o faturamento da barbearia?',
        answer:
          'Não. Nos planos Equipe e Salão, cada barbeiro tem o próprio acesso e vê só os seus agendamentos e o extrato das suas comissões.',
      },
      { question: 'E se o cliente não pagar o sinal?', answer: RESPOSTA_SINAL_NAO_PAGO },
      { question: 'O dinheiro do sinal cai na minha conta na hora?', answer: RESPOSTA_SINAL_NA_CONTA },
    ],
  },
  ctaFinal: {
    eyebrow: 'Chega de agenda no papel',
    title: 'Sua barbearia com a cadeira cheia e o WhatsApp sob controle.',
    text: 'Deixe que o EasyAgenda+ cuide dos agendamentos, dos sinais e dos lembretes enquanto você cuida dos cortes.',
  },
};

export const SALAO: ConteudoSegmento = {
  caminho: '/salao-de-beleza',
  segmento: 'salao',
  seo: {
    title: 'Sistema de agendamento para salão de beleza | EasyAgenda+',
    description:
      'Agenda online para salão de beleza com sinal via Pix, lista de espera que preenche desistências, lembretes no WhatsApp, caixa e comissões da equipe. 7 dias grátis sem cartão.',
    keywords: [
      'sistema para salão de beleza',
      'agendamento online salão de beleza',
      'agenda para cabeleireiro',
      'comissão de salão de beleza',
      'lista de espera salão',
    ],
  },
  hero: {
    selo: 'Feito para salões de beleza',
    tituloAntes: 'Serviço de 3 horas não pode virar',
    destaque: 'horário vazio',
    tituloDepois: '.',
    subtitulo:
      'Sinal no Pix para os serviços longos, lista de espera que avisa quem quer a vaga e convite no WhatsApp para a cliente voltar no tempo certo.',
  },
  dores: {
    eyebrow: 'Soluções pensadas no salão',
    title: 'Agenda de salão cheia, do primeiro ao último horário',
    subtitle: 'Veja como o EasyAgenda+ resolve três dores de quem tem cadeiras, lavatório e equipe para organizar.',
    itens: [
      {
        icone: 'hourglass_empty',
        tag: 'Dor 01: Desistência em serviço longo',
        title: 'Mechas desmarcadas e uma tarde inteira parada',
        description:
          'A cliente desiste de um serviço de várias horas em cima da hora e a profissional fica sem atendimento justo no horário mais longo do dia.',
        solutionLabel: 'Solução: Sinal via Pix por serviço',
        solutionText:
          'Você define o percentual do sinal em cada serviço, inclusive um sinal maior para os mais longos. A cliente paga ao agendar pelo link e o valor cai direto na sua conta.',
      },
      {
        icone: 'hourglass_top',
        tag: 'Dor 02: Vaga aberta em cima da hora',
        title: 'Cancelamento que ninguém fica sabendo',
        description:
          'Uma cliente desmarca e o horário fica vazio, mesmo com outras clientes querendo um encaixe naquele dia.',
        solutionLabel: 'Solução: Lista de espera com aviso automático',
        solutionText:
          'Com a automação ligada, quando alguém desmarca com pelo menos 1 hora de antecedência, o EasyAgenda+ avisa no WhatsApp até 1, 3 ou 5 clientes da lista que combinam com o horário. Quem agendar primeiro fica com a vaga.',
      },
      {
        icone: 'account_balance_wallet',
        tag: 'Dor 03: Comissões da equipe',
        title: 'Profissionais sem saber quanto vão receber',
        description:
          'Fechar o mês com várias profissionais, comissões diferentes e pagamentos em Pix, cartão e dinheiro vira uma tarde de planilha.',
        solutionLabel: 'Solução: Comissões e acesso individual',
        solutionText:
          'O caixa separa as formas de pagamento e calcula a comissão de cada profissional. Cada uma vê só os próprios agendamentos e o extrato dela, sem acesso ao faturamento do salão. Nos planos Equipe e Salão.',
      },
    ],
  },
  galeria: {
    ...GALERIA_PADRAO,
    title: 'Seus serviços e preços na mesma página do agendamento',
    subtitle: 'A cliente vê os serviços do salão na sua página e agenda logo abaixo.',
    itens: [
      {
        photo: '/images/segmentos/salao-1.webp',
        alt: 'Cabeleireira fazendo escova modelada com secador e escova redonda',
        duration: '1h de duração',
        title: 'Escova Modelada',
        price: 90,
      },
      {
        photo: '/images/segmentos/salao-2.webp',
        alt: 'Cabeleireira aplicando mechas com papel-alumínio em cliente',
        duration: '3h 30m de duração',
        title: 'Mechas & Tonalização',
        price: 380,
      },
      {
        photo: '/images/segmentos/salao-3.webp',
        alt: 'Cliente recebendo hidratação capilar no lavatório do salão',
        duration: '1h 30m de duração',
        title: 'Cronograma Capilar',
        price: 150,
      },
    ],
  },
  planos: {
    recomendacao: 'Mais de 5 profissionais? O plano Salão é sob consulta e não tem limite de equipe.',
    title: 'Planos para salões de todos os tamanhos',
    subtitle: 'Até 5 profissionais no plano Equipe. Acima disso, o plano Salão é montado com você.',
  },
  faq: {
    title: 'Perguntas comuns de salões de beleza',
    subtitle: 'Respostas diretas sobre como a plataforma funciona na rotina do salão.',
    itens: [
      {
        question: 'Tenho mais de 5 profissionais. Qual plano uso?',
        answer:
          'O plano Salão, sob consulta. Ele não tem limite de profissionais e soma o salão-parceiro a tudo o que o Equipe já tem, como comissões, clube e pacotes. Fale com a gente pelo WhatsApp para montar o valor.',
      },
      {
        question: 'Consigo vender clube de assinatura e pacotes?',
        answer:
          'Sim, a partir do plano Equipe. Você monta clubes mensais e pacotes de sessões com os serviços e as profissionais que escolher.',
      },
      {
        question: 'A lista de espera funciona sozinha?',
        answer:
          'Funciona depois que você liga a automação. Quando alguém desmarca com pelo menos 1 hora de antecedência, as clientes da lista que combinam com o horário recebem o aviso no WhatsApp com o link para agendar.',
      },
      { question: 'O dinheiro do sinal cai na minha conta na hora?', answer: RESPOSTA_SINAL_NA_CONTA },
    ],
  },
  ctaFinal: {
    eyebrow: 'Agenda sem buracos',
    title: 'Seu salão com a agenda cheia e a equipe organizada.',
    text: 'Deixe que o EasyAgenda+ cuide dos agendamentos, dos sinais, da lista de espera e das comissões enquanto vocês cuidam das clientes.',
  },
};

export const ESTETICA: ConteudoSegmento = {
  caminho: '/estetica',
  segmento: 'estetica',
  seo: {
    title: 'Sistema de agendamento para clínica de estética | EasyAgenda+',
    description:
      'Agenda online para clínicas e espaços de estética com sinal via Pix, ficha de clientes, lembretes no WhatsApp e convite para a próxima sessão no tempo certo. 7 dias grátis sem cartão.',
    keywords: [
      'sistema para clínica de estética',
      'agendamento online estética',
      'agenda para esteticista',
      'software para estética',
      'agenda de massoterapia',
    ],
  },
  hero: {
    selo: 'Feito para estética e bem-estar',
    tituloAntes: 'Protocolo que dá resultado precisa de',
    destaque: 'sessão em dia',
    tituloDepois: '.',
    subtitulo:
      'Sua cliente agenda pelo link, paga o sinal no Pix e recebe no WhatsApp o lembrete do atendimento e o convite para a próxima sessão.',
  },
  dores: {
    eyebrow: 'Soluções pensadas na sala',
    title: 'Estética com a agenda organizada e a cliente voltando',
    subtitle: 'Veja como o EasyAgenda+ resolve três dores de quem atende com sala, maca e equipamento reservados.',
    itens: [
      {
        icone: 'event_busy',
        tag: 'Dor 01: Falta na sala reservada',
        title: 'Sala e equipamento parados por uma falta',
        description:
          'A cliente não aparece num procedimento longo e a sala reservada fica vazia, sem tempo de encaixar outra pessoa.',
        ...SOLUCAO_SINAL,
      },
      {
        icone: 'event_repeat',
        tag: 'Dor 02: Sessões espaçadas demais',
        title: 'Cliente que esquece a próxima sessão e perde o resultado',
        description:
          'Entre uma sessão e outra a rotina aperta, a cliente esquece de agendar e o tratamento perde o ritmo.',
        solutionLabel: 'Solução: Hora de voltar',
        solutionText:
          'Você liga a automação e define o prazo: o intervalo de cada cliente ou um número fixo de dias. Quando chega a hora, ela recebe no WhatsApp o convite para agendar a próxima sessão.',
      },
      {
        icone: 'contact_page',
        tag: 'Dor 03: Histórico espalhado',
        title: 'Informações da cliente em papel e conversa antiga',
        description:
          'Na hora do atendimento, os dados e o histórico da cliente estão num caderno, numa planilha ou perdidos no WhatsApp.',
        solutionLabel: 'Solução: Ficha de clientes',
        solutionText:
          'Os dados e o histórico de atendimentos de cada cliente ficam na ficha dela, à mão no celular na hora do atendimento.',
      },
    ],
  },
  galeria: {
    ...GALERIA_PADRAO,
    title: 'Seus procedimentos e preços na mesma página do agendamento',
    subtitle: 'A cliente vê seus procedimentos na sua página e agenda logo abaixo.',
    itens: [
      {
        photo: '/images/segmentos/estetica-1.webp',
        alt: 'Esteticista fazendo limpeza de pele em cliente deitada na maca',
        duration: '1h 15m de duração',
        title: 'Limpeza de Pele Profunda',
        price: 160,
      },
      {
        photo: '/images/segmentos/estetica-2.webp',
        alt: 'Esteticista fazendo drenagem linfática nas pernas de cliente',
        duration: '1h de duração',
        title: 'Drenagem Linfática',
        price: 140,
      },
      {
        photo: '/images/segmentos/estetica-3.webp',
        alt: 'Terapeuta fazendo massagem relaxante nas costas de cliente',
        duration: '50m de duração',
        title: 'Massagem Relaxante',
        price: 120,
      },
    ],
  },
  planos: {
    recomendacao: 'Atende sozinha? Comece pelo Solo. Com até 5 profissionais, o Equipe inclui comissões.',
    title: 'O plano certo para o seu espaço de estética',
    subtitle: 'No plano mensal, sem fidelidade. E sem taxas ocultas. Da esteticista autônoma à clínica com equipe.',
  },
  faq: {
    title: 'Perguntas comuns de clínicas de estética',
    subtitle: 'Respostas diretas sobre como a plataforma funciona na rotina de atendimentos.',
    itens: [
      {
        question: 'Consigo vender pacotes de sessões?',
        answer:
          'Sim, a partir do plano Equipe. Você monta pacotes de sessões e clubes mensais com os serviços e as profissionais que escolher.',
      },
      {
        question: 'A cliente recebe lembrete antes do atendimento?',
        answer: 'Sim. O bot do WhatsApp envia o lembrete do horário e pede a confirmação da cliente.',
      },
      {
        question: 'Preciso de computador na recepção?',
        answer:
          'Não. O EasyAgenda+ funciona no celular: você confirma horários e consulta a ficha da cliente entre um atendimento e outro.',
      },
      { question: 'E se a cliente não pagar o sinal?', answer: RESPOSTA_SINAL_NAO_PAGO },
      { question: 'O dinheiro do sinal cai na minha conta na hora?', answer: RESPOSTA_SINAL_NA_CONTA },
    ],
  },
  ctaFinal: {
    eyebrow: 'Mais resultado, menos falta',
    title: 'Sua agenda de estética cheia e suas clientes voltando no tempo certo.',
    text: 'Deixe que o EasyAgenda+ cuide dos agendamentos, dos sinais e dos lembretes enquanto você cuida dos protocolos.',
  },
};

export const CILIOS: ConteudoSegmento = {
  caminho: '/cilios-e-sobrancelhas',
  segmento: 'cilios',
  seo: {
    title: 'Agendamento para lash designer e designer de sobrancelhas | EasyAgenda+',
    description:
      'Agenda online para extensão de cílios e design de sobrancelhas com sinal via Pix, convite de manutenção no WhatsApp e link na bio. 7 dias grátis sem cartão.',
    keywords: [
      'agenda para lash designer',
      'agendamento online extensão de cílios',
      'sistema para designer de sobrancelhas',
      'manutenção de cílios',
      'agenda para cílios',
    ],
  },
  hero: {
    selo: 'Feito para lash e brow designers',
    tituloAntes: 'Manutenção de cílios',
    destaque: 'no dia certo',
    tituloDepois: ', sem você precisar lembrar.',
    subtitulo:
      'A cliente agenda pelo link da bio, paga o sinal no Pix e recebe no WhatsApp o convite para a manutenção no prazo que você definiu.',
  },
  dores: {
    eyebrow: 'Soluções pensadas na maca',
    title: 'A agenda de uma lash designer não pode depender da memória',
    subtitle: 'Veja como o EasyAgenda+ resolve três dores de quem passa horas com pinça e cola na mão.',
    itens: [
      {
        icone: 'person_off',
        tag: 'Dor 01: Falta em procedimento longo',
        title: 'Duas horas de maca reservadas para quem não veio',
        description:
          'Uma extensão leva horas. Quando a cliente falta, esse tempo não volta e outra cliente ficou sem horário.',
        ...SOLUCAO_SINAL,
      },
      {
        icone: 'alarm',
        tag: 'Dor 02: Manutenção atrasada',
        title: 'Cliente que volta com metade dos fios',
        description:
          'A cliente perde o prazo da manutenção, os fios caem e o que era manutenção vira uma aplicação inteira.',
        solutionLabel: 'Solução: Hora de voltar',
        solutionText:
          'Você define o prazo de manutenção de cada cliente ou um número fixo de dias. Quando chega a hora, ela recebe no WhatsApp o convite para agendar.',
      },
      {
        icone: 'speaker_notes_off',
        tag: 'Dor 03: Directs no meio do procedimento',
        title: 'Parar a aplicação para responder preço e horário',
        description:
          'Você com a pinça na mão tendo que parar para avisar que não tem vaga sábado de manhã, perdendo foco e tempo.',
        solutionLabel: 'Solução: Link com horários em tempo real',
        solutionText:
          'Cole seu link no Instagram e no WhatsApp. A cliente clica, vê só os horários livres, escolhe o serviço e agenda em segundos.',
      },
    ],
  },
  galeria: {
    ...GALERIA_PADRAO,
    title: 'Seus serviços de cílios e sobrancelhas na página do agendamento',
    subtitle: 'A cliente vê seus serviços e preços na sua página e agenda logo abaixo.',
    itens: [
      {
        photo: '/images/segmentos/cilios-1.webp',
        alt: 'Lash designer aplicando extensão de cílios volume brasileiro com pinça',
        duration: '2h de duração',
        title: 'Extensão Volume Brasileiro',
        price: 180,
      },
      {
        photo: '/images/segmentos/cilios-2.webp',
        alt: 'Cliente sorrindo com cílios curvados após lash lifting',
        duration: '1h de duração',
        title: 'Lash Lifting',
        price: 120,
      },
      {
        photo: '/images/segmentos/cilios-3.webp',
        alt: 'Designer de sobrancelhas aplicando henna com pincel em cliente',
        duration: '45m de duração',
        title: 'Design de Sobrancelha com Henna',
        price: 60,
      },
    ],
  },
  planos: {
    recomendacao: 'Recomendado pra quem atende sozinha: comece pelo plano Solo',
    title: 'O plano sob medida pra quem atende na própria maca',
    subtitle: 'No plano mensal, sem fidelidade. E sem taxas ocultas. Só o que você precisa pra focar nos seus atendimentos.',
  },
  faq: {
    title: 'Perguntas comuns de lash e brow designers',
    subtitle: 'Respostas diretas sobre como a plataforma funciona na sua rotina de atendimentos.',
    itens: [
      {
        question: 'Dá para definir um prazo de manutenção diferente para cada cliente?',
        answer:
          'Sim. A Hora de voltar usa o intervalo de cada cliente ou um número fixo de dias que você escolhe (21 por padrão).',
      },
      { question: 'E se a cliente não pagar o sinal?', answer: RESPOSTA_SINAL_NAO_PAGO },
      {
        question: 'Preciso de computador no estúdio?',
        answer:
          'Não. O EasyAgenda+ foi feito para usar no celular. Você confirma horários e consulta dados de clientes entre um atendimento e outro.',
      },
      { question: 'O dinheiro do sinal cai na minha conta na hora?', answer: RESPOSTA_SINAL_NA_CONTA },
    ],
  },
  ctaFinal: {
    eyebrow: 'Agenda leve',
    title: 'Sua maca ocupada e suas clientes voltando para a manutenção.',
    text: 'Deixe que o EasyAgenda+ cuide dos agendamentos, dos sinais e dos lembretes pra você se dedicar aos seus atendimentos.',
  },
};

/** Todas as páginas de segmento, na ordem do rodapé e do sitemap. */
export const PAGINAS_DE_SEGMENTO: ConteudoSegmento[] = [BARBEARIA, NAIL_DESIGNERS, CILIOS, SALAO, ESTETICA];
