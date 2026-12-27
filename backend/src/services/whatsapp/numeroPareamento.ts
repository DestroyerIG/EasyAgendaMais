/**
 * Número para o código de pareamento: só dígitos, com DDI. Quem digita só DDD + número
 * (10 ou 11 dígitos) recebe o 55 do Brasil na frente. Devolve null se não parece um
 * número de WhatsApp (precisa de 12 a 15 dígitos com o DDI).
 */
export function numeroParaPareamento(valor: unknown): string | null {
  if (typeof valor !== 'string' && typeof valor !== 'number') return null;
  let digitos = String(valor).replace(/\D/g, '');
  if (digitos.length === 10 || digitos.length === 11) digitos = `55${digitos}`;
  return digitos.length >= 12 && digitos.length <= 15 ? digitos : null;
}
