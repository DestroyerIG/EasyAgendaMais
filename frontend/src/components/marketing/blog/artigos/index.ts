import type { Artigo } from '../tipos';
import { COMO_DIMINUIR_FALTAS } from './comoDiminuirFaltas';
import { COMO_FAZER_CLIENTE_VOLTAR } from './comoFazerClienteVoltar';
import { MENSAGEM_DE_LEMBRETE } from './mensagemDeLembrete';
import { SINAL_NO_PIX } from './sinalNoPix';

/** Todos os artigos publicados, do mais recente para o mais antigo. Novo artigo: crie o arquivo e inclua aqui. */
export const ARTIGOS: Artigo[] = [
  COMO_FAZER_CLIENTE_VOLTAR,
  COMO_DIMINUIR_FALTAS,
  MENSAGEM_DE_LEMBRETE,
  SINAL_NO_PIX,
].sort((a, b) => b.publicadoEm.localeCompare(a.publicadoEm));

export function artigoPorSlug(slug: string): Artigo | undefined {
  return ARTIGOS.find((artigo) => artigo.slug === slug);
}

/** Outros artigos para "Leia também": primeiro os que dividem segmento, depois os mais recentes. */
export function artigosRelacionados(artigo: Artigo, quantidade = 2): Artigo[] {
  const outros = ARTIGOS.filter((a) => a.slug !== artigo.slug);
  const compartilhaSegmento = (a: Artigo) => a.segmentos.some((s) => artigo.segmentos.includes(s));
  return [...outros.filter(compartilhaSegmento), ...outros.filter((a) => !compartilhaSegmento(a))].slice(0, quantidade);
}
