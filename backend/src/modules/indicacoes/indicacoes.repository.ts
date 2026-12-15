import { prisma } from '../../config/prisma.js';
import type { Contato } from './indicacoes.rules.js';
import type { NovaIndicacao, OrigemIndicacao } from './indicacoes.types.js';

// SQL cru, no molde de embaixadores.

export const indicacoesRepository = {
  /** Só embaixador aprovado: pausado e encerrado não marcam gente nova. */
  async embaixadorPorApelido(apelido: string): Promise<{ id: string; nome: string; apelido: string } | null> {
    const r = await prisma.$queryRaw<{ id: string; nome: string; apelido: string }[]>`
      SELECT id, nome, apelido FROM embaixadores WHERE apelido = ${apelido} AND status = 'aprovado' LIMIT 1`;
    return r[0] ?? null;
  },

  async gravarNoPendente(pendenteId: string, embaixadorId: string | null, origem: OrigemIndicacao | null): Promise<void> {
    await prisma.$executeRaw`
      UPDATE pending_registrations SET indicado_por = ${embaixadorId}::uuid, indicacao_origem = ${origem}
      WHERE id = ${pendenteId}::uuid`;
  },

  async doPendente(pendenteId: string): Promise<{ embaixadorId: string; origem: OrigemIndicacao } | null> {
    const r = await prisma.$queryRaw<{ indicado_por: string; indicacao_origem: OrigemIndicacao | null }[]>`
      SELECT indicado_por, indicacao_origem FROM pending_registrations
      WHERE id = ${pendenteId}::uuid AND indicado_por IS NOT NULL`;
    return r[0] ? { embaixadorId: r[0].indicado_por, origem: r[0].indicacao_origem ?? 'codigo' } : null;
  },

  /** O embaixador e os negócios dele: o ligado à candidatura e o que tem o mesmo e-mail. */
  contatosDoEmbaixador(embaixadorId: string): Promise<Contato[]> {
    return prisma.$queryRaw<Contato[]>`
      SELECT email, whatsapp, NULL::text AS "cpfCnpj" FROM embaixadores WHERE id = ${embaixadorId}::uuid
      UNION ALL
      SELECT b.email, b.whatsapp, b.cpf_cnpj::text FROM businesses b
      JOIN embaixadores e ON e.id = ${embaixadorId}::uuid AND (b.id = e.business_id OR lower(b.email) = lower(e.email))`;
  },

  async inserir(n: NovaIndicacao): Promise<void> {
    await prisma.$executeRaw`
      INSERT INTO indicacoes (embaixador_id, business_id, origem, situacao, motivo, desconto_percentual)
      VALUES (${n.embaixadorId}::uuid, ${n.businessId}::uuid, ${n.origem}, ${n.situacao}, ${n.motivo}, ${n.descontoPercentual}::int)
      ON CONFLICT (business_id) DO NOTHING`;
  },

  /** Quem se candidatou antes de ter conta: o negócio novo com o mesmo e-mail passa a ser o dele. */
  async ligarEmbaixadorPeloEmail(businessId: string, email: string): Promise<void> {
    await prisma.$executeRaw`
      UPDATE embaixadores SET business_id = ${businessId}::uuid, atualizado_em = now()
      WHERE business_id IS NULL AND status IN ('pendente', 'aprovado', 'pausado') AND lower(email) = lower(${email})`;
  },
};
