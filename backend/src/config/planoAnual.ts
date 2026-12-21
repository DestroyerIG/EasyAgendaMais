// Chave da oferta anual. Desligada, só a primeira compra é bloqueada: renovação, upgrade, estorno e
// avisos de pagamento de quem já tem um contrato continuam funcionando.
export const planoAnualAtivo = (): boolean => process.env.PLANO_ANUAL_ATIVO === 'true';
