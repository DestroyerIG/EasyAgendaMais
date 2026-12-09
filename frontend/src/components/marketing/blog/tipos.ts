/**
 * Artigo do blog. O texto fica em código (um arquivo por artigo em ./artigos) para a página
 * sair estática, sem sistema de conteúdo externo, e passar pelos mesmos testes das páginas de venda.
 *
 * Nos textos, **negrito** e [link](/caminho) são reconhecidos.
 */
export type BlocoArtigo =
  | { tipo: 'p'; texto: string }
  | { tipo: 'h2'; texto: string }
  | { tipo: 'h3'; texto: string }
  | { tipo: 'lista'; itens: string[]; numerada?: boolean }
  /** Modelo de mensagem pronto para copiar (aparece em caixa, com as quebras de linha). */
  | { tipo: 'modelo'; titulo: string; texto: string }
  /** Observação em destaque. */
  | { tipo: 'destaque'; texto: string }
  /** Chamada para o EasyAgenda+ no meio do texto. */
  | { tipo: 'produto'; titulo: string; texto: string };

export type SegmentoDoBlog = 'todos' | 'barbearia' | 'salao' | 'estetica' | 'cilios' | 'unhas';

export interface Artigo {
  slug: string;
  /** Título da página e do Google (até ~65 caracteres). */
  titulo: string;
  /** Descrição de busca (110 a 160 caracteres). */
  descricao: string;
  /** Resumo mostrado na lista do blog e abaixo do título. */
  resumo: string;
  categoria: string;
  segmentos: SegmentoDoBlog[];
  /** AAAA-MM-DD */
  publicadoEm: string;
  atualizadoEm?: string;
  capa: { src: string; alt: string };
  blocos: BlocoArtigo[];
}
