import { prisma } from '../../config/prisma.js';
import type { Contato, MotivoAutoindicacao } from './indicacoes.rules.js';
import type { NovaIndicacao, OrigemIndicacao, SituacaoIndicacao } from './indicacoes.types.js';

// SQL cru, no molde de embaixadores.

export interface LinhaIndicado {
  embaixador_id: string;
  business_id: string;
  negocio: string;
  criado_em: Date;
  origem: OrigemIndicacao;
  situacao: SituacaoIndicacao;
  motivo: MotivoAutoindicacao | null;
  primeiro_pagamento_em: Date | null;
  negocio_ativo: boolean;
  em_cortesia: boolean;
  status_assinatura: string | null;
  inadimplente_desde: Date | null;
  fim_do_periodo: Date | null;
}

export interface LinhaCortesiaAtual {
  embaixador_id: string;
  aprovado: boolean;
  fim: Date | null;
  encerrada_em: Date | null;
  situacao: string;
  conquistada_em: Date | null;
  tolerancia_desde: Date | null;
}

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

  /** Desconto ainda não usado do negócio indicado. */
  async descontoDoNegocio(businessId: string): Promise<{ nome: string; percentual: number } | null> {
    const r = await prisma.$queryRaw<{ nome: string; percentual: number }[]>`
      SELECT e.nome, i.desconto_percentual AS percentual
      FROM indicacoes i JOIN embaixadores e ON e.id = i.embaixador_id
      WHERE i.business_id = ${businessId}::uuid AND i.situacao = 'valida'
        AND i.desconto_percentual > 0 AND i.desconto_usado_em IS NULL`;
    return r[0] ?? null;
  },

  /** Atômico: só o primeiro a chamar recebe true. */
  async gastarDesconto(businessId: string): Promise<boolean> {
    const n = await prisma.$executeRaw`
      UPDATE indicacoes SET desconto_usado_em = now()
      WHERE business_id = ${businessId}::uuid AND situacao = 'valida' AND desconto_usado_em IS NULL`;
    return n > 0;
  },

  async devolverDesconto(businessId: string): Promise<void> {
    await prisma.$executeRaw`
      UPDATE indicacoes SET desconto_usado_em = NULL WHERE business_id = ${businessId}::uuid`;
  },

  /**
   * Indicados com o dia da primeira mensalidade paga e não estornada (estorno muda internal_status).
   * Diferença de upgrade não é mensalidade.
   */
  indicadosDe(embaixadorIds: string[]): Promise<LinhaIndicado[]> {
    return prisma.$queryRaw<LinhaIndicado[]>`
      SELECT i.embaixador_id, i.business_id, b.name AS negocio, i.criado_em, i.origem, i.situacao, i.motivo,
             (SELECT MIN(bp.paid_at) FROM billing_payments bp
              WHERE bp.business_id = i.business_id AND bp.paid_at IS NOT NULL
                AND bp.tipo <> 'upgrade' AND bp.internal_status = 'active') AS primeiro_pagamento_em,
             (b.active = true) AS negocio_ativo, (b.cortesia_id IS NOT NULL) AS em_cortesia,
             b.subscription_status AS status_assinatura, b.inadimplente_desde,
             COALESCE(b.current_period_end AT TIME ZONE 'UTC', b.subscription_current_period_end AT TIME ZONE 'UTC') AS fim_do_periodo
      FROM indicacoes i JOIN businesses b ON b.id = i.business_id
      WHERE i.embaixador_id = ANY(${embaixadorIds}::uuid[])
      ORDER BY i.criado_em DESC`;
  },

  /** A cortesia de hoje (ou a última) de cada embaixador, inclusive a concedida antes de ele ser ligado ao negócio. */
  cortesiasDe(embaixadorIds: string[]): Promise<LinhaCortesiaAtual[]> {
    return prisma.$queryRaw<LinhaCortesiaAtual[]>`
      SELECT DISTINCT ON (e.id) e.id AS embaixador_id, (e.status = 'aprovado') AS aprovado, c.fim, c.encerrada_em,
             c.situacao, c.conquistada_em, c.tolerancia_desde
      FROM embaixadores e
      JOIN cortesias c ON c.embaixador_id = e.id OR (c.embaixador_id IS NULL AND c.business_id = e.business_id)
      WHERE e.id = ANY(${embaixadorIds}::uuid[])
      ORDER BY e.id, (c.situacao = 'ativa') DESC, c.concedida_em DESC`;
  },

  async doNegocio(businessId: string): Promise<{ id: string; nome: string; situacao: SituacaoIndicacao } | null> {
    const r = await prisma.$queryRaw<{ id: string; nome: string; situacao: SituacaoIndicacao }[]>`
      SELECT e.id, e.nome, i.situacao FROM indicacoes i JOIN embaixadores e ON e.id = i.embaixador_id
      WHERE i.business_id = ${businessId}::uuid`;
    return r[0] ?? null;
  },
};
