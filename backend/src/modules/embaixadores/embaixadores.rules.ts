import type { AcaoAdmin, StatusEmbaixador } from './embaixadores.types.js';

export const APELIDO_MAX = 30;
export const PAGANTES_PARA_RENOVAR = 3;

const APELIDO_RE = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;

export function normalizarApelido(bruto: string): string {
  return bruto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, APELIDO_MAX)
    .replace(/-+$/g, '');
}

export function apelidoValido(a: string): boolean {
  return APELIDO_RE.test(a);
}

const TRANSICOES: Record<AcaoAdmin, Partial<Record<StatusEmbaixador, StatusEmbaixador>>> = {
  aprovar: { pendente: 'aprovado' },
  recusar: { pendente: 'recusado' },
  pausar: { aprovado: 'pausado' },
  encerrar: { aprovado: 'encerrado', pausado: 'encerrado' },
  reativar: { pausado: 'aprovado' },
};

export function proximoStatus(atual: StatusEmbaixador, acao: AcaoAdmin): StatusEmbaixador | null {
  return TRANSICOES[acao][atual] ?? null;
}

export function textoAvisoWhatsapp(e: {
  nome: string;
  status: 'aprovado' | 'recusado';
  motivo?: string | null;
}): string {
  const primeiro = e.nome.trim().split(/\s+/)[0] ?? e.nome;
  if (e.status === 'aprovado') {
    return (
      `Olá, ${primeiro}! Sua candidatura ao programa de embaixadores do EasyAgenda+ foi aprovada. ` +
      `Você vai usar o plano de cortesia e ele é renovado a cada período em que você trouxer ` +
      `${PAGANTES_PARA_RENOVAR} pagantes. Em breve mandamos por aqui os próximos passos e o material de divulgação.`
    );
  }
  return (
    `Olá, ${primeiro}! Obrigado pelo interesse no programa de embaixadores do EasyAgenda+. ` +
    `Desta vez não conseguimos aprovar sua candidatura. Motivo: ${e.motivo ?? 'não informado'}. ` +
    `Você pode se candidatar de novo quando quiser.`
  );
}

export function linkWhatsapp(whatsapp: string, texto: string): string {
  const digitos = whatsapp.replace(/\D/g, '');
  const numero = digitos.length >= 12 && digitos.startsWith('55') ? digitos : `55${digitos}`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}
