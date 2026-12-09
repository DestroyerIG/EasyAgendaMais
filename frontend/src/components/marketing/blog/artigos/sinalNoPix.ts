import type { Artigo } from '../tipos';

export const SINAL_NO_PIX: Artigo = {
  slug: 'como-cobrar-sinal-no-pix-agendamento',
  titulo: 'Sinal no Pix no agendamento: como cobrar sem perder clientes',
  descricao:
    'Quanto cobrar de sinal, em quais serviços, o que fazer quando o cliente desmarca e como explicar a regra sem parecer chato. Guia com modelo de mensagem.',
  resumo:
    'Quanto cobrar, em quais serviços, o que fazer quando o cliente desmarca e como explicar a regra sem afastar ninguém.',
  categoria: 'Pagamentos',
  segmentos: ['todos'],
  publicadoEm: '2026-12-09',
  capa: {
    src: '/images/blog/como-cobrar-sinal-no-pix-agendamento.webp',
    alt: 'Barbeiro fazendo corte degradê em cliente na barbearia',
  },
  blocos: [
    {
      tipo: 'p',
      texto:
        'Cobrar sinal é a forma mais direta de proteger a sua agenda. Quem paga uma parte do serviço para reservar o horário quase sempre aparece, e quando não aparece, o horário não fica totalmente no prejuízo. Com o Pix, ficou simples: o cliente paga em segundos, de qualquer banco.',
    },
    {
      tipo: 'p',
      texto:
        'O medo mais comum é perder clientes. Na prática, quem reclama do sinal costuma ser justamente quem marcava sem compromisso. O segredo está em como você cobra e explica.',
    },
    { tipo: 'h2', texto: 'O que é o sinal' },
    {
      tipo: 'p',
      texto:
        'É uma parte do valor do serviço paga no momento do agendamento. Ele **não é uma taxa a mais**: o valor é descontado no dia do atendimento. Se o serviço custa R$ 150 e o sinal é de 30%, o cliente paga R$ 45 para reservar e R$ 105 no dia.',
    },
    { tipo: 'h2', texto: 'Quanto cobrar' },
    {
      tipo: 'p',
      texto:
        'Trabalhar com um percentual do serviço é o mais justo, porque acompanha o preço de cada procedimento. Um bom ponto de partida é entre 20% e 30%. Em serviços longos ou caros, como extensão de cílios, mechas, progressiva ou pacotes de estética, faz sentido um percentual maior, porque uma falta nesses horários pesa muito mais.',
    },
    {
      tipo: 'destaque',
      texto:
        'O sinal precisa ser grande o bastante para o cliente pensar duas vezes antes de faltar, e pequeno o bastante para não travar o agendamento.',
    },
    { tipo: 'h2', texto: 'Em quais serviços cobrar' },
    {
      tipo: 'lista',
      itens: [
        '**Serviços longos:** ocupam boa parte do dia e são difíceis de repor de última hora.',
        '**Serviços caros:** a falta leva embora uma fatia grande do faturamento.',
        '**Horários disputados:** sábado, fim de tarde e véspera de feriado.',
        '**Clientes novos:** ainda não existe histórico de compromisso.',
      ],
    },
    {
      tipo: 'p',
      texto:
        'Não precisa cobrar sinal de tudo. Um corte rápido ou uma sobrancelha de 20 minutos pode ficar sem sinal, se a sua agenda costuma ter procura para esses horários.',
    },
    { tipo: 'h2', texto: 'Defina a regra antes de cobrar' },
    {
      tipo: 'p',
      texto: 'Antes do primeiro sinal, decida e escreva o que acontece em cada situação:',
    },
    {
      tipo: 'lista',
      itens: [
        '**O cliente veio:** o sinal é descontado do valor do serviço.',
        '**Desmarcou com antecedência** (por exemplo, até 24 horas antes): o sinal vale para remarcar.',
        '**Desmarcou em cima da hora ou faltou:** o sinal fica como pagamento pelo horário reservado.',
        '**Você precisou desmarcar:** o cliente escolhe entre remarcar ou receber o sinal de volta.',
      ],
    },
    {
      tipo: 'p',
      texto:
        'Regra escrita evita discussão. Coloque na bio, na página de agendamento e na mensagem de cobrança.',
    },
    { tipo: 'h2', texto: 'Como explicar sem parecer chato' },
    {
      tipo: 'p',
      texto:
        'Fale do benefício para o cliente: o horário fica garantido para ele. Evite tom de ameaça, como "quem faltar perde o dinheiro". Um exemplo:',
    },
    {
      tipo: 'modelo',
      titulo: 'Mensagem de cobrança do sinal',
      texto:
        'Oi, {nome}! Seu horário de {serviço} está pré-reservado para {dia} às {horário}.\n\nPara garantir a vaga, é só pagar o sinal de R$ {valor} pelo Pix abaixo. Ele é descontado do valor no dia.\n\nPrecisou desmarcar? Avise até 24 horas antes e o sinal vale para remarcar.',
    },
    { tipo: 'h2', texto: 'Cuidados importantes' },
    {
      tipo: 'lista',
      itens: [
        '**Use uma chave Pix do negócio.** CNPJ ou chave aleatória passam mais confiança do que o seu celular pessoal.',
        '**Confira o pagamento no extrato do banco** antes de considerar o horário garantido. Print de tela pode ser editado.',
        '**Dê um prazo para o pagamento.** Sem prazo, o horário fica preso esperando um Pix que não vem.',
        '**Seja coerente.** Se a regra diz que o sinal fica com você em caso de falta, aplique para todos.',
      ],
    },
    {
      tipo: 'produto',
      titulo: 'Sinal no Pix direto no agendamento',
      texto:
        'No EasyAgenda+, você define o percentual do sinal em cada serviço. Quem agenda pelo seu link recebe o Pix na hora, a vaga fica reservada por 15, 30 ou 60 minutos esperando o pagamento, e o dinheiro cai direto na sua conta. O EasyAgenda+ não cobra comissão sobre o sinal.',
    },
    { tipo: 'h2', texto: 'Resumo' },
    {
      tipo: 'lista',
      numerada: true,
      itens: [
        'Use um percentual do serviço, começando entre 20% e 30%.',
        'Priorize serviços longos, caros, horários disputados e clientes novos.',
        'Escreva a regra para cada situação antes de cobrar.',
        'Explique o sinal como garantia do horário, não como punição.',
        'Use chave Pix do negócio, confira no extrato e dê prazo para pagar.',
      ],
    },
    {
      tipo: 'p',
      texto:
        'O sinal funciona melhor junto com confirmação e lembrete. Veja as [7 atitudes para diminuir faltas](/blog/como-diminuir-faltas-de-clientes).',
    },
  ],
};
