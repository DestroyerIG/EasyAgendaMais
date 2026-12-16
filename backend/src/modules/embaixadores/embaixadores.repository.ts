import { prisma } from '../../config/prisma.js';
import type { SituacaoAviso, StatusEmbaixador } from './embaixadores.types.js';

// SQL cru, no molde de depoimentos. atualizado_em não tem gatilho: todo UPDATE grava.

export interface NovaCandidatura {
  businessId: string | null;
  nome: string;
  whatsapp: string;
  email: string;
  cidade: string;
  uf: string;
  perfil: string;
  segmento: string;
  redeSocial: string | null;
  seguidores: number | null;
  planoDivulgacao: string;
  jaUsa: boolean;
  apelido: string;
}

export interface AdminLinha {
  id: string;
  business_id: string | null;
  negocio: string | null;
  nome: string;
  whatsapp: string;
  email: string;
  cidade: string;
  uf: string;
  perfil: string;
  segmento: string;
  rede_social: string | null;
  seguidores: number | bigint | null;
  plano_divulgacao: string;
  ja_usa: boolean;
  apelido: string;
  status: StatusEmbaixador;
  motivo_recusa: string | null;
  decidido_em: Date | null;
  criado_em: Date;
}

export interface LinhaDecisao {
  status: StatusEmbaixador;
  business_id: string | null;
  nome: string;
  email: string;
  apelido: string;
}

export const embaixadoresRepository = {
  /** Candidatura não recusada da mesma pessoa (e-mail ou WhatsApp): pendente ou já participante. */
  async ativaDe(email: string, whatsapp: string): Promise<StatusEmbaixador | null> {
    const r = await prisma.$queryRaw<{ status: StatusEmbaixador }[]>`
      SELECT status FROM embaixadores
      WHERE status <> 'recusado' AND (email = ${email} OR whatsapp = ${whatsapp})
      ORDER BY criado_em DESC LIMIT 1`;
    return r[0]?.status ?? null;
  },

  async apelidoReservado(apelido: string): Promise<boolean> {
    const r = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM embaixadores WHERE apelido = ${apelido} AND status <> 'recusado' LIMIT 1`;
    return r.length > 0;
  },

  async inserir(c: NovaCandidatura): Promise<void> {
    await prisma.$executeRaw`
      INSERT INTO embaixadores
        (business_id, nome, whatsapp, email, cidade, uf, perfil, segmento, rede_social, seguidores,
         plano_divulgacao, ja_usa, apelido, aceitou_termos_em)
      VALUES
        (${c.businessId}::uuid, ${c.nome}, ${c.whatsapp}, ${c.email}, ${c.cidade}, ${c.uf}, ${c.perfil},
         ${c.segmento}, ${c.redeSocial}, ${c.seguidores}::int, ${c.planoDivulgacao}, ${c.jaUsa},
         ${c.apelido}, now())`;
  },

  async idInserido(email: string, apelido: string): Promise<string | null> {
    const r = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM embaixadores WHERE email = ${email} AND apelido = ${apelido}
      ORDER BY criado_em DESC LIMIT 1`;
    return r[0]?.id ?? null;
  },

  /** Do negócio, ou com o e-mail da dona (quem se candidatou pela página pública antes). */
  /** Pelo negócio ou, se a candidatura não tem negócio ligado, pelo e-mail. A ativa vem antes da mais recente. */
  async daEmpresa(businessId: string, email: string): Promise<{ id: string; status: StatusEmbaixador; apelido: string } | null> {
    const r = await prisma.$queryRaw<{ id: string; status: StatusEmbaixador; apelido: string }[]>`
      SELECT id, status, apelido FROM embaixadores
      WHERE business_id = ${businessId}::uuid OR (business_id IS NULL AND lower(email) = ${email})
      ORDER BY (status IN ('aprovado', 'pausado')) DESC, criado_em DESC LIMIT 1`;
    return r[0] ?? null;
  },

  async avisoFechado(businessId: string): Promise<SituacaoAviso | null> {
    const r = await prisma.$queryRaw<{ fechado: SituacaoAviso | null }[]>`
      SELECT metadata->>'avisoEmbaixadorFechado' AS fechado FROM businesses WHERE id = ${businessId}::uuid`;
    return r[0]?.fechado ?? null;
  },

  async fecharAviso(businessId: string, situacao: SituacaoAviso): Promise<void> {
    await prisma.$executeRaw`
      UPDATE businesses
      SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('avisoEmbaixadorFechado', ${situacao}::text)
      WHERE id = ${businessId}::uuid`;
  },

  async paraDecidir(id: string): Promise<LinhaDecisao | null> {
    const r = await prisma.$queryRaw<LinhaDecisao[]>`
      SELECT status, business_id, nome, email, apelido FROM embaixadores WHERE id = ${id}::uuid`;
    return r[0] ?? null;
  },

  /** Só muda se o status ainda for o lido: duas decisões ao mesmo tempo não se sobrepõem. */
  async mudarStatus(
    id: string,
    de: StatusEmbaixador,
    para: StatusEmbaixador,
    adminId: string,
    motivo: string | null,
  ): Promise<boolean> {
    const n = await prisma.$executeRaw`
      UPDATE embaixadores
      SET status = ${para}, decidido_em = now(), decidido_por = ${adminId}::uuid,
          motivo_recusa = ${motivo}, atualizado_em = now()
      WHERE id = ${id}::uuid AND status = ${de}`;
    return n > 0;
  },

  /** Quem se candidatou sem login mas já tem conta com o mesmo e-mail. */
  async ligarNegocioPeloEmail(id: string): Promise<void> {
    await prisma.$executeRaw`
      UPDATE embaixadores e SET business_id = b.id, atualizado_em = now()
      FROM businesses b
      WHERE e.id = ${id}::uuid AND e.business_id IS NULL AND lower(b.email) = lower(e.email)`;
  },

  listar(status: StatusEmbaixador[]): Promise<AdminLinha[]> {
    return prisma.$queryRaw<AdminLinha[]>`
      SELECT e.id, e.business_id, b.name AS negocio, e.nome, e.whatsapp, e.email, e.cidade, e.uf,
             e.perfil, e.segmento, e.rede_social, e.seguidores, e.plano_divulgacao, e.ja_usa, e.apelido,
             e.status, e.motivo_recusa, e.decidido_em, e.criado_em
      FROM embaixadores e
      LEFT JOIN businesses b ON b.id = e.business_id
      WHERE e.status = ANY(${status})
      ORDER BY e.criado_em DESC
      LIMIT 500`;
  },
};
