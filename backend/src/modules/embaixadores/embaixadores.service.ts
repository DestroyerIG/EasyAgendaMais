import { AppError, ValidationError } from '../../utils/errors.js';
import logger from '../../utils/logger.js';
import { auditLogService } from '../../services/auditLogService.js';
import { emailService } from '../../services/emailService.js';
import { gratuidadeService } from '../cortesias/gratuidade.service.js';
import { indicacoesService } from '../indicacoes/indicacoes.service.js';
import type { ResumoIndicacoes } from '../indicacoes/indicacoes.types.js';
import { embaixadoresRepository as repo } from './embaixadores.repository.js';
import type { AdminLinha } from './embaixadores.repository.js';
import { DESCONTO_INDICACAO_PERCENTUAL, DIAS_TOLERANCIA, INDICADOS_ATIVOS } from './embaixadores.constantes.js';
import {
  apelidoValido,
  linkIndicacao,
  linkWhatsapp,
  normalizarApelido,
  proximoStatus,
  textoAvisoWhatsapp,
} from './embaixadores.rules.js';
import type {
  Aba,
  AcaoAdmin,
  AvisoHoje,
  CandidaturaInput,
  EmbaixadorAdmin,
  MinhaCandidatura,
  PainelEmbaixador,
  SituacaoAviso,
  StatusEmbaixador,
} from './embaixadores.types.js';

export const MOTIVO_MIN = 5;

type RequisicaoAuditavel = Parameters<typeof auditLogService.logAdminAction>[0]['req'];
export interface UsuarioAdmin {
  userId: string;
  businessId?: string | null;
}

const apelidoEmUso = () => new AppError('Esse apelido já está em uso. Escolha outro.', 409, 'APELIDO_EM_USO');

/** Prisma embrulha o erro do Postgres em $executeRaw (P2010 + meta.code). */
function violouUnico(e: unknown): boolean {
  const err = e as { code?: string; meta?: { code?: string } } | null;
  return err?.code === '23505' || err?.meta?.code === '23505';
}

const STATUS_DA_ABA: Record<Aba, StatusEmbaixador[]> = {
  pendentes: ['pendente'],
  aprovados: ['aprovado', 'pausado', 'encerrado'],
  recusados: ['recusado'],
};

const linkDe = (apelido: string): string => linkIndicacao(emailService.getFrontendBaseUrl(), apelido);

function aviso(l: AdminLinha): string | null {
  if (l.status === 'aprovado') {
    return linkWhatsapp(l.whatsapp, textoAvisoWhatsapp({ nome: l.nome, status: l.status, link: linkDe(l.apelido), apelido: l.apelido }));
  }
  if (l.status === 'recusado') {
    return linkWhatsapp(l.whatsapp, textoAvisoWhatsapp({ nome: l.nome, status: l.status, motivo: l.motivo_recusa }));
  }
  return null;
}

/** False se não saiu: a decisão vale, e o admin avisa pelo WhatsApp. */
async function avisarPorEmail(id: string, envio: () => Promise<{ delivered: boolean }>): Promise<boolean> {
  try {
    return (await envio()).delivered;
  } catch (err) {
    logger.error({ err, embaixadorId: id }, 'Falha ao enviar o e-mail da decisão sobre o embaixador');
    return false;
  }
}

const SEM_INDICACOES: ResumoIndicacoes = { cadastros: 0, pagantes: 0, ativos: 0, gratuidade: null };

const paraAdmin = (l: AdminLinha, resumo: ResumoIndicacoes = SEM_INDICACOES, precisaConceder = false): EmbaixadorAdmin => ({
  id: l.id,
  negocio: l.negocio,
  negocioId: l.business_id,
  nome: l.nome,
  whatsapp: l.whatsapp,
  email: l.email,
  cidade: l.cidade,
  uf: l.uf,
  perfil: l.perfil,
  segmento: l.segmento,
  redeSocial: l.rede_social,
  seguidores: l.seguidores === null ? null : Number(l.seguidores),
  planoDivulgacao: l.plano_divulgacao,
  jaUsa: l.ja_usa,
  apelido: l.apelido,
  status: l.status,
  motivoRecusa: l.motivo_recusa,
  decididoEm: l.decidido_em ? l.decidido_em.toISOString() : null,
  criadoEm: l.criado_em.toISOString(),
  avisoWhatsapp: aviso(l),
  link: linkDe(l.apelido),
  ...resumo,
  meta: INDICADOS_ATIVOS,
  precisaConceder,
});

export const embaixadoresService = {
  async candidatar(
    input: CandidaturaInput,
    businessId: string | null,
  ): Promise<{ id: string | null } | { ignorado: true }> {
    if (input.site && input.site.trim() !== '') return { ignorado: true };

    const apelido = normalizarApelido(input.apelido);
    if (!apelidoValido(apelido)) {
      throw new AppError(
        'Apelido inválido: use de 3 a 30 letras, números ou hífens.',
        400,
        'APELIDO_INVALIDO',
      );
    }
    const existente = await repo.ativaDe(input.email, input.whatsapp);
    if (existente === 'pendente') {
      throw new AppError(
        'Já existe uma candidatura em análise com esse e-mail ou WhatsApp.',
        409,
        'CANDIDATURA_PENDENTE',
      );
    }
    if (existente) {
      throw new AppError(
        'Esse e-mail ou WhatsApp já participa do programa de embaixadores. Fale com o suporte se precisar de ajuda.',
        409,
        'JA_PARTICIPA',
      );
    }
    if (await repo.apelidoReservado(apelido)) throw apelidoEmUso();

    try {
      await repo.inserir({
        businessId,
        nome: input.nome,
        whatsapp: input.whatsapp,
        email: input.email,
        cidade: input.cidade,
        uf: input.uf,
        perfil: input.perfil,
        segmento: input.segmento,
        redeSocial: input.redeSocial ?? null,
        seguidores: input.seguidores ?? null,
        planoDivulgacao: input.planoDivulgacao,
        jaUsa: input.jaUsa,
        apelido,
      });
    } catch (e) {
      if (violouUnico(e)) throw apelidoEmUso();
      throw e;
    }
    return { id: await repo.idInserido(input.email, apelido) };
  },

  async apelidoDisponivel(bruto: string): Promise<{ apelido: string; disponivel: boolean }> {
    const apelido = normalizarApelido(bruto);
    if (!apelidoValido(apelido)) return { apelido, disponivel: false };
    return { apelido, disponivel: !(await repo.apelidoReservado(apelido)) };
  },

  async minha(businessId: string, email: string): Promise<MinhaCandidatura | null> {
    const c = await repo.daEmpresa(businessId, email.trim().toLowerCase());
    return c && { status: c.status, apelido: c.apelido };
  },

  async aviso(businessId: string): Promise<AvisoHoje> {
    return { fechado: await repo.avisoFechado(businessId) };
  },

  async fecharAviso(businessId: string, situacao: SituacaoAviso): Promise<void> {
    await repo.fecharAviso(businessId, situacao);
  },

  /** Painel da dona embaixadora: só totais, porque a Política de Privacidade não deixa mostrar os indicados. */
  async painel(businessId: string, email: string): Promise<PainelEmbaixador | null> {
    const c = await repo.daEmpresa(businessId, email.trim().toLowerCase());
    if (c?.status !== 'aprovado' && c?.status !== 'pausado') return null;
    const { cadastros, pagantes, ativos, gratuidade } = (await indicacoesService.relatorio([c.id])).get(c.id) ?? SEM_INDICACOES;
    const ativo = c.status === 'aprovado';
    return {
      status: c.status,
      apelido: ativo ? c.apelido : null,
      link: ativo ? linkDe(c.apelido) : null,
      cadastros,
      pagantes,
      ativos,
      meta: INDICADOS_ATIVOS,
      gratuidade,
      descontoPercentual: DESCONTO_INDICACAO_PERCENTUAL,
      diasTolerancia: DIAS_TOLERANCIA,
    };
  },

  async listar(aba: Aba): Promise<EmbaixadorAdmin[]> {
    const linhas = await repo.listar(STATUS_DA_ABA[aba]);
    if (aba !== 'aprovados') return linhas.map((l) => paraAdmin(l));
    const [resumos, doAdmin] = await Promise.all([
      indicacoesService.relatorio(linhas.map((l) => l.id)),
      gratuidadeService.dependemDoAdmin(),
    ]);
    return linhas.map((l) => paraAdmin(l, resumos.get(l.id), doAdmin.has(l.id)));
  },

  async decidir(
    id: string,
    acao: AcaoAdmin,
    admin: UsuarioAdmin,
    motivo?: string,
    req: RequisicaoAuditavel = null,
  ): Promise<{ emailEnviado: boolean | null }> {
    const atual = await repo.paraDecidir(id);
    if (!atual) throw new AppError('Candidatura não encontrada', 404, 'NOT_FOUND');

    const para = proximoStatus(atual.status, acao);
    if (!para) {
      throw new AppError(`Não é possível ${acao} uma candidatura com status ${atual.status}.`, 409, 'TRANSICAO_INVALIDA');
    }
    const motivoLimpo = motivo?.trim() ?? '';
    if (acao === 'recusar' && motivoLimpo.length < MOTIVO_MIN) {
      throw new ValidationError(`Informe o motivo da recusa (mínimo de ${MOTIVO_MIN} caracteres).`);
    }

    const mudou = await repo.mudarStatus(id, atual.status, para, admin.userId, acao === 'recusar' ? motivoLimpo : null);
    if (!mudou) {
      throw new AppError('A candidatura mudou enquanto você decidia. Recarregue a lista.', 409, 'TRANSICAO_INVALIDA');
    }

    try {
      await auditLogService.logAdminAction({
        req,
        actionType: `EMBAIXADOR_${acao.toUpperCase()}`,
        actorUserId: admin.userId,
        actorBusinessId: admin.businessId ?? null,
        targetBusinessId: atual.business_id,
        resourceType: 'embaixador',
        resourceId: id,
        details: acao === 'recusar' ? { motivo: motivoLimpo } : null,
      });
    } catch (err) {
      logger.error({ err, acao, resourceId: id }, 'Falha ao registrar auditoria de embaixador');
    }

    if (acao === 'recusar') {
      return {
        emailEnviado: await avisarPorEmail(id, () =>
          emailService.sendRecusaEmbaixador({ to: atual.email, nome: atual.nome, motivo: motivoLimpo })),
      };
    }
    if (acao !== 'aprovar') return { emailEnviado: null };
    try {
      await repo.ligarNegocioPeloEmail(id);
    } catch (err) {
      logger.error({ err, embaixadorId: id }, 'Falha ao ligar o embaixador ao negócio de mesmo e-mail');
    }
    return {
      emailEnviado: await avisarPorEmail(id, () =>
        emailService.sendAprovacaoEmbaixador({ to: atual.email, nome: atual.nome, link: linkDe(atual.apelido), codigo: atual.apelido })),
    };
  },
};
