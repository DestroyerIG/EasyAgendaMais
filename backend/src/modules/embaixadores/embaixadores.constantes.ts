/** Com esta quantidade de indicados com a assinatura em dia, o embaixador não paga a mensalidade. */
export const INDICADOS_ATIVOS = 3;
/** Prazo para repor quando faltam indicados ativos. A página pública e os e-mails citam estes números. */
export const DIAS_TOLERANCIA = 30;
/** A falta só vira e-mail depois destes dias: um Pix pago com atraso curto não gera alarme. */
export const DIAS_ANTES_DO_AVISO = 3;
/** Dias entre o fim da gratuidade e a cobrança: a rotina do dia seguinte ainda reconhece quem repôs no último dia. */
export const DIAS_ATE_COBRAR = 2;
/**
 * Desconto do indicado na primeira mensalidade. É copiado para a indicação: mudar aqui só vale para cadastros novos.
 * As artes do kit (frontend/public/embaixadores) trazem este número escrito: mudar aqui exige refazê-las.
 */
export const DESCONTO_INDICACAO_PERCENTUAL = 30;
