import { prisma } from '../../config/prisma.js';
import { codigoBemFormado, expiraEm, gerarCodigo, hashCodigo, type TipoCodigo } from './codigos.rules.js';

// A quem o código se refere. confirmar_email vale pelo e-mail (o cadastro ainda não tem usuário);
// redefinir_senha, pelo usuário; trocar_email, pelo usuário e o endereço novo.
export type AlvoCodigo =
  | { tipo: 'confirmar_email'; email: string }
  | { tipo: 'redefinir_senha'; userId: string }
  | { tipo: 'trocar_email'; userId: string; email: string };

export interface CodigoConsumido {
  userId: string | null;
  email: string | null;
}

const normalizarEmail = (email: string): string => email.trim().toLowerCase();

export const codigosService = {
  /**
   * Gera um código novo e devolve o código em claro (para o link do e-mail).
   * Os códigos anteriores do mesmo tipo e alvo, ainda não usados, deixam de valer.
   */
  async emitir(alvo: AlvoCodigo, agora: Date = new Date()): Promise<string> {
    const userId = 'userId' in alvo ? alvo.userId : null;
    const email = 'email' in alvo ? normalizarEmail(alvo.email) : null;
    const tipo: TipoCodigo = alvo.tipo;

    const codigo = gerarCodigo();
    await prisma.$transaction([
      prisma.authCodigo.updateMany({
        where: { tipo, usadoEm: null, ...(userId ? { userId } : { email }) },
        data: { usadoEm: agora },
      }),
      prisma.authCodigo.create({
        data: { tipo, userId, email, tokenHash: hashCodigo(codigo), expiraEm: expiraEm(tipo, agora) },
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
      select: { userId: true, email: true },
    });
    return registro ? { userId: registro.userId, email: registro.email } : null;
  },

  /** Anula os códigos pendentes do usuário (por exemplo, depois de redefinir a senha). */
  async anularDoUsuario(userId: string, tipo: TipoCodigo, agora: Date = new Date()): Promise<void> {
    await prisma.authCodigo.updateMany({ where: { userId, tipo, usadoEm: null }, data: { usadoEm: agora } });
  },
};
