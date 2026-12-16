import type { Artigo } from '../tipos';

export const COMO_FAZER_CLIENTE_VOLTAR: Artigo = {
  slug: 'como-fazer-cliente-voltar-ao-salao',
  titulo: 'Como fazer o cliente voltar: quando chamar em cada serviço',
  descricao:
    'Cliente satisfeito também some. Veja de quanto em quanto tempo chamar em cada serviço de beleza e copie 5 mensagens de retorno prontas para WhatsApp.',
  resumo:
    'O prazo de retorno de cada serviço, como descobrir o ritmo de cada cliente e 5 mensagens prontas para convidar sem parecer insistente.',
  categoria: 'Clientes',
  segmentos: ['todos'],
  publicadoEm: '2026-12-16',
  capa: {
    src: '/images/blog/como-fazer-cliente-voltar-ao-salao.webp',
    alt: 'Cliente relaxando durante a lavagem do cabelo no salão',
  },
  blocos: [
    {
      tipo: 'p',
      texto:
        'O cliente elogiou, pagou, saiu feliz e nunca mais apareceu. Quando isso acontece, é comum achar que ele não gostou ou que foi para a concorrência. Muitas vezes o motivo é mais simples: a rotina apertou, ele não marcou a volta e ninguém chamou.',
    },
    {
      tipo: 'p',
      texto:
        'A boa notícia é que esse cliente já conhece o seu trabalho. Um convite na hora certa costuma dar menos trabalho do que conquistar alguém do zero. O segredo está em saber qual é a hora certa.',
    },
    { tipo: 'h2', texto: 'Por que um cliente satisfeito some' },
    {
      tipo: 'lista',
      itens: [
        '**Saiu sem marcar a próxima.** Ficou de ver a agenda depois, e o depois não chegou.',
        '**Perdeu a noção do tempo.** Para ele, parece que foi ontem. Na verdade, já faz dois meses.',
        '**Passou do prazo e ficou sem graça.** Deixou a manutenção atrasar e acha que vai ouvir bronca.',
        '**Achou difícil agendar.** Mandou mensagem, a resposta demorou, e ele marcou em outro lugar.',
      ],
    },
    { tipo: 'h2', texto: 'De quanto em quanto tempo chamar em cada serviço' },
    {
      tipo: 'p',
      texto:
        'Use os prazos abaixo como ponto de partida. Eles mudam conforme a técnica, o produto e a pessoa, então vale a sua avaliação profissional.',
    },
    {
      tipo: 'lista',
      itens: [
        '**Corte masculino e barba:** 2 a 4 semanas.',
        '**Manutenção de cílios:** 2 a 3 semanas.',
        '**Manutenção de unha em gel:** 3 a 4 semanas.',
        '**Design de sobrancelha:** 3 a 4 semanas.',
        '**Retoque de raiz:** 4 a 6 semanas.',
        '**Limpeza de pele:** 4 a 6 semanas.',
      ],
    },
    {
      tipo: 'destaque',
      texto:
        'Chame alguns dias antes de o prazo acabar. Assim o cliente ainda encontra um bom horário, e a manutenção não vira um serviço refeito do começo.',
    },
    { tipo: 'h2', texto: 'Descubra o ritmo de cada cliente' },
    {
      tipo: 'p',
      texto:
        'O prazo do serviço é uma média. O do cliente é o que importa. Olhe as últimas visitas dele e conte os dias entre uma e outra. Se os intervalos foram de 28, 30 e 32 dias, o ritmo dele é de cerca de 30 dias.',
    },
    {
      tipo: 'p',
      texto:
        'Passou disso e ele não marcou? É hora de chamar. Já quem veio uma vez só ainda não tem ritmo: nesse caso, use o prazo do serviço.',
    },
    { tipo: 'h2', texto: 'O melhor convite é feito antes de o cliente ir embora' },
    {
      tipo: 'p',
      texto:
        'Com o cliente ainda na cadeira, diga quando ele deve voltar e já ofereça um horário: "Essa manutenção dura umas três semanas. Quer deixar marcado para a mesma hora?". Quem sai com data marcada não depende da memória. Depois é só confirmar na véspera, com um dos [modelos de lembrete de horário](/blog/mensagem-de-lembrete-de-horario-whatsapp).',
    },
    { tipo: 'h2', texto: '5 mensagens prontas para chamar de volta' },
    {
      tipo: 'p',
      texto: 'Troque o que está entre chaves e ajuste o tom para o jeito que você fala com os seus clientes.',
    },
    {
      tipo: 'modelo',
      titulo: '1. Unhas',
      texto:
        'Oi, {nome}! Já faz {dias} dias da sua última manutenção.\n\nPara o gel não descolar nem quebrar, o ideal é cuidar dele esta semana. Escolha o melhor horário aqui: {link de agendamento}',
    },
    {
      tipo: 'modelo',
      titulo: '2. Barbearia',
      texto:
        'Fala, {nome}! Já faz {dias} dias do último corte. Bora dar aquele trato?\n\nOs horários livres estão aqui: {link de agendamento}',
    },
    {
      tipo: 'modelo',
      titulo: '3. Cílios e sobrancelhas',
      texto:
        'Oi, {nome}! Está chegando a hora da sua manutenção de {serviço}.\n\nTenho {dia} às {horário} ou {dia} às {horário}. Qual fica melhor para você?',
    },
    {
      tipo: 'modelo',
      titulo: '4. Cabelo',
      texto:
        'Oi, {nome}! Como está o cabelo? Já faz {dias} dias do seu {último serviço}, e a raiz deve estar aparecendo.\n\nQuer que eu separe um horário para você esta semana?',
    },
    {
      tipo: 'modelo',
      titulo: '5. Estética',
      texto:
        'Olá, {nome}! Tudo bem com a sua pele depois da última sessão de {serviço}?\n\nJá está no período de marcar a próxima. Veja os horários aqui: {link de agendamento}',
    },
    {
      tipo: 'p',
      texto:
        'Todas têm três coisas em comum: o nome do cliente, o motivo do contato e um jeito fácil de marcar. "Oi, sumida!" sozinho não diz por que voltar nem como.',
    },
    { tipo: 'h2', texto: 'O que evitar' },
    {
      tipo: 'lista',
      itens: [
        '**Insistir.** Sem resposta, espere algumas semanas antes de chamar de novo. Mensagem toda semana leva a bloqueio.',
        '**Dar desconto toda vez.** O cliente aprende a esperar a promoção. Primeiro lembre, e deixe o desconto para quem sumiu há muito tempo.',
        '**Mandar o mesmo texto para todo mundo.** Convite de manutenção de gel para quem só faz sobrancelha mostra que você não lembra dele.',
        '**Escrever para quem pediu para não receber.** Anote o pedido e respeite.',
        '**Dar bronca pelo atraso.** Quem já está sem graça some de vez.',
      ],
    },
    {
      tipo: 'p',
      texto:
        'Se o cliente sumiu depois de uma falta, a conversa é outra. Veja como agir em [Como diminuir faltas de clientes](/blog/como-diminuir-faltas-de-clientes).',
    },
    {
      tipo: 'produto',
      titulo: 'A Hora de voltar lembra por você',
      texto:
        'O EasyAgenda+ calcula o intervalo de cada cliente a partir da segunda visita e mostra quem já passou do prazo. Você pode enviar os convites pela tela ou ligar a automação, que chama pelo seu WhatsApp no ritmo de cada cliente ou depois de um número fixo de dias. Quem já tem horário marcado ou pediu para não receber mensagens fica de fora. Está em todos os planos.',
    },
    { tipo: 'h2', texto: 'Resumo' },
    {
      tipo: 'lista',
      numerada: true,
      itens: [
        'Ofereça a próxima data antes de o cliente ir embora.',
        'Comece pelo prazo do serviço e depois siga o ritmo de cada cliente.',
        'Chame alguns dias antes de o prazo acabar.',
        'Diga o nome, o motivo e como marcar.',
        'Sem resposta, dê um tempo antes de chamar de novo.',
        'Respeite quem não quer receber mensagens.',
      ],
    },
  ],
};
