/**
 * whatsappOpcoes.ts — Botões e listas clicáveis do robô (Evolution API 2.4+).
 *
 * Cada etapa manda o texto numerado de sempre e, junto, as opções estruturadas. O texto é a reserva:
 * vai sozinho quando os botões estão desligados, não cabem ou a Evolution recusa o envio.
 *
 * O id de cada opção leva um código calculado do estado da conversa. Um toque só vale se o código bater
 * com o estado atual, então tocar numa mensagem antiga nunca escolhe nada na pergunta de agora.
 */

import { createHash } from 'node:crypto';

/**
 * Máximo de linhas numa lista, contando "Voltar ao menu": 48 horários e o voltar, o tamanho testado no iPhone.
 * Acima disso a etapa vai em texto.
 */
export const MAX_OPCOES_LISTA = 49;
const MAX_BOTOES = 3;
const MAX_TITULO_LINHA = 24;
const MAX_DESCRICAO_LINHA = 72;
const MAX_TITULO_BOTAO = 20;
const MAX_TITULO_MENSAGEM = 80;
const MAX_CORPO = 1024;

export interface Opcao {
  /** O número que a cliente digitaria; 0 volta ao menu. */
  numero: number;
  titulo: string;
  descricao?: string;
  secao?: string;
}

export interface OpcoesDaEtapa {
  formato: 'lista' | 'botoes';
  opcoes: Opcao[];
  /** Texto do botão que abre a lista. */
  textoDoBotao?: string;
}

export interface MensagemDoRobo {
  message: string;
  opcoes?: OpcoesDaEtapa;
}

/** Corpo pronto para a Evolution, sem o número de destino. */
export interface EnvioInterativo {
  rota: 'sendButtons' | 'sendList';
  corpo: Record<string, unknown>;
}

// ── Opções de cada etapa ──────────────────────────────────────────────────────

const VOLTAR: Opcao = { numero: 0, titulo: '↩️ Voltar ao menu' };

const lista = (opcoes: Opcao[], textoDoBotao = 'Ver opções'): OpcoesDaEtapa => ({ formato: 'lista', opcoes, textoDoBotao });
const botoes = (...opcoes: Opcao[]): OpcoesDaEtapa => ({ formato: 'botoes', opcoes });

export const opcoesDoMenu = (itens: Array<{ label: string; emoji?: string | null }>): OpcoesDaEtapa =>
  lista(itens.map((item, i) => ({ numero: i + 1, titulo: `${item.emoji ? `${item.emoji} ` : ''}${item.label}` })));

export const opcoesDeServicos = (
  servicos: Array<{ name: string; price: unknown; duracao: number | null | undefined }>,
): OpcoesDaEtapa =>
  lista([
    ...servicos.map((s, i) => ({
      numero: i + 1,
      titulo: s.name,
      descricao: `R$ ${Number(s.price).toFixed(2)} (${s.duracao} min)`,
    })),
    VOLTAR,
  ], 'Ver serviços');

export const opcoesDeNomes = (itens: Array<{ name: string }>): OpcoesDaEtapa =>
  lista([...itens.map((p, i) => ({ numero: i + 1, titulo: p.name })), VOLTAR]);

/** Datas ou agendamentos já escritos do jeito que a cliente lê. */
export const opcoesDeTextos = (textos: string[], textoDoBotao?: string): OpcoesDaEtapa =>
  lista([...textos.map((titulo, i) => ({ numero: i + 1, titulo })), VOLTAR], textoDoBotao);

const periodoDoDia = (hora: string): string => {
  const h = Number(hora.split(':')[0]);
  if (h < 12) return 'Manhã';
  return h < 18 ? 'Tarde' : 'Noite';
};

export const opcoesDeHorarios = (horarios: string[]): OpcoesDaEtapa =>
  lista([
    ...horarios.map((hora, i) => ({ numero: i + 1, titulo: hora, secao: periodoDoDia(hora) })),
    VOLTAR,
  ], 'Ver horários');

export const opcaoVoltar = (): OpcoesDaEtapa => botoes(VOLTAR);

export const opcoesDepoisDosServicos = (podeAgendar: boolean): OpcoesDaEtapa =>
  podeAgendar ? botoes({ numero: 1, titulo: '📅 Agendar horário' }, VOLTAR) : opcaoVoltar();

export const opcoesRemarcarOuCancelar = (): OpcoesDaEtapa =>
  botoes({ numero: 1, titulo: '🔄 Remarcar' }, { numero: 2, titulo: '❌ Cancelar' }, VOLTAR);

export const opcoesListaDeEspera = (): OpcoesDaEtapa =>
  botoes({ numero: 1, titulo: '🔔 Me avise' }, { numero: 2, titulo: '📅 Outra data' }, VOLTAR);

// ── Código do toque ───────────────────────────────────────────────────────────

const ID_DA_OPCAO = /^ea:([0-9a-f]{12}):(\d{1,2})$/;

/** Muda sempre que a conversa recomeça, troca de etapa ou a pergunta passa a ter outras opções. */
export const codigoDaSessao = (sessao: { id: string; step: string; data: unknown }): string =>
  createHash('sha256')
    .update(JSON.stringify([sessao.id, sessao.step, sessao.data ?? null]))
    .digest('hex')
    .slice(0, 12);

export const lerToque = (id: string | null | undefined): { codigo: string; numero: number } | null => {
  const partes = ID_DA_OPCAO.exec(String(id ?? '').trim());
  return partes ? { codigo: partes[1] as string, numero: Number(partes[2]) } : null;
};

/** Entrada que nenhuma etapa aceita como escolha nem como nome (uma palavra só): faz a etapa repetir a pergunta. */
export const ENTRADA_TOQUE_ANTIGO = 'toque-antigo';
export const AVISO_TOQUE_ANTIGO = 'Essa opção é de uma mensagem anterior e não vale mais. Escolha de novo, por favor. 👇';

// ── Montagem do envio ─────────────────────────────────────────────────────────

/** Negócios com botões ligados: `WHATSAPP_BOTOES_BUSINESS_IDS`, separados por vírgula. Vazia = ninguém. */
export const botoesLigados = (businessId: string | null | undefined): boolean =>
  Boolean(businessId) && (process.env.WHATSAPP_BOTOES_BUSINESS_IDS || '')
    .split(',')
    .some((id) => id.trim().toLowerCase() === String(businessId).toLowerCase());

const cortar = (texto: string, max: number): string => {
  const letras = Array.from(texto.trim());
  return letras.length <= max ? letras.join('') : `${letras.slice(0, max - 1).join('').trimEnd()}…`;
};

const LINHA_NUMERADA = /^\s*\*?(\d{1,2})\*?\s*•/;

/** O texto sem as linhas "*1* • …" das opções que viraram botão. Outra lista numerada, escrita pelo negócio, fica. */
export const textoSemNumeros = (texto: string, numeros: number[]): string =>
  texto
    .split('\n')
    .filter((linha) => {
      const numero = LINHA_NUMERADA.exec(linha)?.[1];
      return numero === undefined || !numeros.includes(Number(numero));
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** A Evolution exige título e corpo: o primeiro parágrafo curto vira título (ela já põe em negrito). */
const separarTitulo = (texto: string): { titulo: string; corpo: string } => {
  const [primeiro = '', ...resto] = texto.split('\n\n');
  if (primeiro && !primeiro.includes('\n') && primeiro.length <= MAX_TITULO_MENSAGEM) {
    return {
      titulo: primeiro.replace(/\*/g, ''),
      corpo: resto.join('\n\n').trim() || 'Toque no botão abaixo para escolher.',
    };
  }
  return { titulo: 'Escolha uma opção', corpo: texto || 'Toque no botão abaixo para escolher.' };
};

const linhaDaLista = (opcao: Opcao, codigo: string): Record<string, string> => {
  const title = cortar(opcao.titulo, MAX_TITULO_LINHA);
  // Nome cortado aparece inteiro na descrição, para a cliente não escolher no escuro.
  const descricao = [title === opcao.titulo.trim() ? '' : opcao.titulo.trim(), opcao.descricao ?? '']
    .filter(Boolean)
    .join(' · ');
  return {
    title,
    rowId: `ea:${codigo}:${opcao.numero}`,
    ...(descricao ? { description: cortar(descricao, MAX_DESCRICAO_LINHA) } : {}),
  };
};

/** null quando não dá para mandar clicável (opções demais, vazias ou texto longo): vai o texto numerado. */
export const montarEnvioInterativo = (
  texto: string,
  { formato, opcoes, textoDoBotao }: OpcoesDaEtapa,
  codigo: string,
): EnvioInterativo | null => {
  const limite = formato === 'botoes' ? MAX_BOTOES : MAX_OPCOES_LISTA;
  if (!opcoes.length || opcoes.length > limite || opcoes.some((o) => !o.titulo?.trim())) return null;

  const { titulo, corpo } = separarTitulo(textoSemNumeros(texto, opcoes.map((o) => o.numero)));
  if (corpo.length > MAX_CORPO) return null;

  if (formato === 'botoes') {
    return {
      rota: 'sendButtons',
      corpo: {
        title: titulo,
        description: corpo,
        footer: 'Toque em um botão',
        buttons: opcoes.map((o) => ({
          type: 'reply',
          displayText: cortar(o.titulo, MAX_TITULO_BOTAO),
          id: `ea:${codigo}:${o.numero}`,
        })),
      },
    };
  }

  const secoes = new Map<string, Array<Record<string, string>>>();
  for (const opcao of opcoes) {
    const nome = opcao.secao ?? (opcao.numero === 0 ? 'Outras opções' : 'Opções');
    secoes.set(nome, [...(secoes.get(nome) ?? []), linhaDaLista(opcao, codigo)]);
  }
  return {
    rota: 'sendList',
    corpo: {
      title: titulo,
      description: corpo,
      buttonText: textoDoBotao ?? 'Ver opções',
      footerText: 'Toque no botão para escolher',
      sections: [...secoes].map(([title, rows]) => ({ title, rows })),
    },
  };
};

/**
 * Pedido do sinal com o botão que abre o link. O link continua escrito no texto. Não há botão de copiar o
 * código Pix: a mensagem é dada como entregue, mas não aparece no iPhone (testado em 2026-12-17).
 */
export const montarBotaoDePagamento = (texto: string, url: string): EnvioInterativo | null =>
  texto.length > MAX_CORPO || !/^https?:\/\//i.test(url) ? null : {
    rota: 'sendButtons',
    corpo: {
      title: '💳 Pagamento do sinal',
      description: texto,
      buttons: [{ type: 'url', displayText: 'Pagar sinal', url }],
    },
  };
