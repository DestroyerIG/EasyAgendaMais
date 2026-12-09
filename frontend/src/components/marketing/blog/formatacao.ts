import type { Artigo, BlocoArtigo } from './tipos';

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** "2026-12-09" → "9 de dezembro de 2026" (sem fuso horário: a data é só o dia). */
export function dataPorExtenso(ymd: string): string {
  const [ano, mes, dia] = ymd.split('-').map(Number);
  return `${dia} de ${MESES[mes - 1]} de ${ano}`;
}

/** Âncora do subtítulo: "1. Confirme o horário" → "confirme-o-horario". */
export function ancora(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/^\d+\.\s*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function textoDoBloco(bloco: BlocoArtigo): string {
  switch (bloco.tipo) {
    case 'lista':
      return bloco.itens.join(' ');
    case 'modelo':
    case 'produto':
      return `${bloco.titulo} ${bloco.texto}`;
    default:
      return bloco.texto;
  }
}

/** Minutos de leitura, a ~200 palavras por minuto (mínimo 1). */
export function minutosDeLeitura(artigo: Artigo): number {
  const palavras = artigo.blocos.map(textoDoBloco).join(' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(palavras / 200));
}

export type TrechoDeTexto =
  | { tipo: 'texto'; valor: string }
  | { tipo: 'negrito'; valor: string }
  | { tipo: 'link'; valor: string; href: string };

/** Reconhece **negrito** e [texto](/caminho) dentro de um parágrafo. */
export function trechosDoTexto(texto: string): TrechoDeTexto[] {
  const trechos: TrechoDeTexto[] = [];
  const padrao = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let ultimo = 0;
  for (const achado of texto.matchAll(padrao)) {
    const inicio = achado.index ?? 0;
    if (inicio > ultimo) trechos.push({ tipo: 'texto', valor: texto.slice(ultimo, inicio) });
    if (achado[1] !== undefined) trechos.push({ tipo: 'negrito', valor: achado[1] });
    else trechos.push({ tipo: 'link', valor: achado[2], href: achado[3] });
    ultimo = inicio + achado[0].length;
  }
  if (ultimo < texto.length) trechos.push({ tipo: 'texto', valor: texto.slice(ultimo) });
  return trechos;
}

/** Links internos citados no artigo (para conferir nos testes que todos existem). */
export function linksDoArtigo(artigo: Artigo): string[] {
  return artigo.blocos
    .flatMap((bloco) => (bloco.tipo === 'lista' ? bloco.itens : [textoDoBloco(bloco)]))
    .flatMap((texto) => trechosDoTexto(texto))
    .flatMap((trecho) => (trecho.tipo === 'link' ? [trecho.href] : []));
}
