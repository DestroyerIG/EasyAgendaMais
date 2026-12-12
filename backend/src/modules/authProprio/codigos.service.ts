import { prisma } from '../../config/prisma.js';
import { codigoBemFormado, expiraEm, gerarCodigo, hashCodigo, type TipoCodigo } from './codigos.rules.js';

export interface CodigoConsumido {
  userId: string;
  emailDestino: string | null;
}

export const codigosService = {
  /**
   * Gera um código novo e devolve o código em claro (para o link do e-mail).
   * Os códigos anteriores do mesmo tipo e usuário, ainda não usados, deixam de valer.
   */
  async emitir(
    { userId, tipo, emailDestino = null }: { userId: string; tipo: TipoCodigo; emailDestino?: string | null },
    agora: Date = new Date()
  ): Promise<string> {
    const codigo = gerarCodigo();
    await prisma.$transaction([
      prisma.authCodigo.updateMany({
        where: { userId, tipo, usadoEm: null },
        data: { usadoEm: agora },
      }),
      prisma.authCodigo.create({
        data: { userId, tipo, tokenHash: hashCodigo(codigo), emailDestino, expiraEm: expiraEm(tipo, agora) },
      }),
    ]);
    return codigo;
  },

  /**
   * Consome o código: vale uma vez, do tipo pedido e dentro da validade.
   * A marcação de uso é atômica (updateMany com as condições), então dois pedidos
   * simultâneos com o mesmo código não passam os dois. Devolve null se não valer.
   */
  async consumir(codigo: unknown, tipo: TipoCodigo, agora: Date = new Date()): Promise<CodigoConsumido | null> {
    if (!codigoBemFormado(codigo)) return null;
    const tokenHash = hashCodigo(codigo);

    const marcado = await prisma.authCodigo.updateMany({
      where: { tokenHash, tipo, usadoEm: null, expiraEm: { gt: agora } },
      data: { usadoEm: agora },
    });
    if (marcado.count !== 1) return null;

    const registro = await prisma.authCodigo.findUnique({
      where: { tokenHash },
      select: { userId: true, emailDestino: true },
    });
    return registro ? { userId: registro.userId, emailDestino: registro.emailDestino } : null;
  },
};
