import type { SegmentoAdmin, StatusAdmin, TipoAlerta } from '@/types/admin';

// Rótulos do SuperAdmin. Os mesmos textos do CSV do backend (painel.service).

export const ROTULO_STATUS: Record<StatusAdmin, string> = {
  ativo: 'Ativo',
  teste: 'Teste',
  carencia: 'Em carência',
  bloqueado_cobranca: 'Bloqueado por cobrança',
  teste_encerrado: 'Teste encerrado',
  bloqueado_admin: 'Bloqueado pelo admin',
  cancelado: 'Cancelado',
  cortesia: 'Cortesia',
};

export const ROTULO_PLANO: Record<string, string> = {
  basico: 'Solo',
  profissional: 'Equipe',
  premium: 'Salão',
};

export const ROTULO_SEGMENTO: Record<SegmentoAdmin, string> = {
  barbearia: 'Barbearia',
  unhas: 'Unhas',
  cilios_sobrancelhas: 'Cílios e sobrancelhas',
  cabelo: 'Cabelo',
  estetica: 'Estética',
  outro: 'Outro',
};

export const SEGMENTOS_ADMIN = Object.keys(ROTULO_SEGMENTO) as SegmentoAdmin[];
export const STATUS_ADMIN = Object.keys(ROTULO_STATUS) as StatusAdmin[];
export const PLANOS_ADMIN = Object.keys(ROTULO_PLANO);

const tem = (mapa: Record<string, string>, chave: string) => Object.prototype.hasOwnProperty.call(mapa, chave);

/** Plano do catálogo (Solo, Equipe, Salão). Fora dele não há preço: a tela mostra "—". */
export const planoNoCatalogo = (plano: string): boolean => tem(ROTULO_PLANO, plano);

/** Plano fora do catálogo aparece com o próprio id. */
export const rotuloPlano = (plano: string): string => (tem(ROTULO_PLANO, plano) ? ROTULO_PLANO[plano] : plano);

/** Segmento fora da lista aparece com o próprio id. */
export const rotuloSegmento = (segmento: string): string =>
  tem(ROTULO_SEGMENTO, segmento) ? ROTULO_SEGMENTO[segmento as SegmentoAdmin] : segmento;

export const rotuloStatus = (status: string): string =>
  tem(ROTULO_STATUS, status) ? ROTULO_STATUS[status as StatusAdmin] : status;

const ROTULO_ACAO: Record<string, string> = {
  TENANT_BLOCKED: 'Conta bloqueada',
  TENANT_UNBLOCKED: 'Conta desbloqueada',
  TENANT_SOFT_DELETED: 'Conta excluída',
  USER_BLOCKED: 'Usuário bloqueado',
  USER_UNBLOCKED: 'Usuário desbloqueado',
  SUBSCRIPTION_RESYNC_TRIGGERED: 'Assinatura sincronizada com o gateway',
  SUBSCRIPTION_PLAN_OVERRIDE: 'Plano alterado manualmente',
  SUBSCRIPTION_STATUS_OVERRIDE: 'Status alterado manualmente',
  SUBSCRIPTION_CANCELED: 'Assinatura cancelada',
  TRIAL_EXTENDED: 'Teste grátis estendido',
  SALAO_VALUE_SET: 'Valor do Salão definido',
  SALAO_ANNUAL_VALUE_SET: 'Valor anual do Salão definido',
  ANUAL_REFUND_REQUESTED: 'Estorno do plano anual pedido',
  CORTESIA_CONCEDIDA: 'Cortesia concedida',
  CORTESIA_RENOVADA: 'Cortesia renovada',
  CORTESIA_ENCERRADA: 'Cortesia encerrada',
  CORTESIA_VENCIDA: 'Cortesia vencida',
  GRATUIDADE_CONQUISTADA: 'Embaixador: gratuidade conquistada',
  GRATUIDADE_MANTIDA: 'Embaixador: gratuidade mantida',
  GRATUIDADE_TOLERANCIA: 'Embaixador: prazo para repor indicados',
  GRATUIDADE_REATIVADA: 'Embaixador: gratuidade reativada',
  conta_backup: 'Backup da conta baixado',
};

/** Código de ação da auditoria em português; código desconhecido aparece como veio. */
export const rotuloAcao = (codigo: string): string => (tem(ROTULO_ACAO, codigo) ? ROTULO_ACAO[codigo] : codigo);

const ROTULO_ALERTA_ANUAL: Record<string, string> = {
  pagamento_duplicado: 'Pagou duas vezes: os dois anos contam. Ofereça a devolução de um deles.',
  upgrade_sem_anual: 'Pagou a mudança de plano, mas o ano já não valia. Devolva o valor.',
  mensalidade_paga_no_anual: 'Pagou uma mensalidade com o ano valendo. Devolva a mensalidade no Asaas.',
  assinatura_mensal_ativa: 'A assinatura mensal continua ativa no Asaas. Cancele por lá.',
  estorno_parcial: 'O Asaas devolveu só parte do valor. Confira por lá.',
  estorno_fora_de_ordem: 'Estorno de um contrato que não era o último. Confira o plano e a data de fim.',
  contestacao: 'Pagamento contestado no cartão.',
};

/** Alerta de um contrato anual, com o que fazer; código desconhecido aparece como veio. */
export const rotuloAlertaAnual = (codigo: string): string => (tem(ROTULO_ALERTA_ANUAL, codigo) ? ROTULO_ALERTA_ANUAL[codigo] : codigo);

const MENSAGEM_ALERTA: Record<TipoAlerta, string> = {
  anual: 'Oi, {dono}! Aqui é do EasyAgenda+. Queremos falar sobre o pagamento do plano anual do {negocio}. Pode ser agora?',
  cobranca:
    'Oi, {dono}! Aqui é do EasyAgenda+. A mensalidade do {negocio} ainda não foi confirmada. Quer ajuda para regularizar? Dá para pagar pelo Pix direto no painel.',
  teste_sem_onboarding:
    'Oi, {dono}! Aqui é do EasyAgenda+. O teste grátis do {negocio} termina em breve e a configuração ainda não foi concluída. Quer ajuda para terminar?',
  whatsapp:
    'Oi, {dono}! Aqui é do EasyAgenda+. O WhatsApp do {negocio} está desconectado, então os lembretes não estão saindo. Quer ajuda para reconectar?',
  sem_agendamento:
    'Oi, {dono}! Aqui é do EasyAgenda+. O {negocio} não registra agendamentos há alguns dias. Está tudo certo por aí? Podemos ajudar?',
};

/**
 * Mensagem de WhatsApp para o dono do negócio em risco. Usa só o primeiro nome do dono; sem
 * nome, a saudação vira "Oi!". Os nomes entram com função de substituição para que `$&` ou `$$`
 * no nome continuem sendo texto.
 */
export function mensagemAlerta(tipo: TipoAlerta, dono: string, negocio: string): string {
  const primeiroNome = dono.trim().split(/\s+/)[0] ?? '';
  const modelo = primeiroNome ? MENSAGEM_ALERTA[tipo] : MENSAGEM_ALERTA[tipo].replace('Oi, {dono}!', 'Oi!');
  return modelo.replace(/\{(dono|negocio)\}/g, (_m, chave: string) => (chave === 'dono' ? primeiroNome : negocio));
}
