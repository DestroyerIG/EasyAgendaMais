import { DESCONTO_INDICACAO_PERCENTUAL, DIAS_TOLERANCIA, INDICADOS_ATIVOS } from './embaixadores.constantes.js';
import type { AcaoAdmin, StatusEmbaixador } from './embaixadores.types.js';

export const APELIDO_MAX = 30;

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

/** Vai no WhatsApp e no e-mail da aprovação. */
export const ONDE_ACOMPANHAR =
  'Acompanhe suas indicações e baixe o material de divulgação em "Embaixador", no menu do seu painel. ' +
  'Se ainda não tem conta no EasyAgenda+, crie uma com o mesmo e-mail da candidatura.';

/** A regra da gratuidade, igual no WhatsApp e no e-mail da aprovação. */
export const REGRA_GRATUIDADE =
  `Com ${INDICADOS_ATIVOS} indicados ativos, você não paga a mensalidade do seu plano de cortesia enquanto eles continuarem ` +
  `com a assinatura em dia. Se faltar algum, você tem ${DIAS_TOLERANCIA} dias para repor.`;

/** Cadastro com o ?ref: o site confere o apelido e guarda a indicação por 60 dias. */
export const linkIndicacao = (base: string, apelido: string): string =>
  `${base.replace(/\/+$/, '')}/cadastro?ref=${encodeURIComponent(apelido)}`;

export function textoAvisoWhatsapp(
  e: { nome: string } & (
    | { status: 'aprovado'; link: string; apelido: string }
    | { status: 'recusado'; motivo?: string | null }
  ),
): string {
  const primeiro = e.nome.trim().split(/\s+/)[0] ?? e.nome;
  if (e.status === 'aprovado') {
    return (
      `Olá, ${primeiro}! Sua candidatura ao programa de embaixadores do EasyAgenda+ foi aprovada. ` +
      `Seu link de indicação é ${e.link} e vale por 60 dias depois do clique. Quem preferir pode digitar o ` +
      `código "${e.apelido}" no cadastro. Quem entra por você ganha ${DESCONTO_INDICACAO_PERCENTUAL}% de desconto na ` +
      `primeira mensalidade dos planos Solo e Equipe. ${REGRA_GRATUIDADE} ${ONDE_ACOMPANHAR}`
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
