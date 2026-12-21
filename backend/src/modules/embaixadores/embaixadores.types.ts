import { z } from 'zod';
import type { Gratuidade } from '../cortesias/gratuidade.rules.js';

export const STATUS = ['pendente', 'aprovado', 'recusado', 'pausado', 'encerrado'] as const;
export type StatusEmbaixador = (typeof STATUS)[number];

export const PERFIS = ['dono', 'profissional', 'influenciador', 'educador', 'outro'] as const;
export const SEGMENTOS = ['barbearia', 'salao', 'nail', 'estetica', 'cilios_sobrancelhas', 'outro'] as const;

export const ACOES = ['aprovar', 'recusar', 'pausar', 'encerrar', 'reativar'] as const;
export type AcaoAdmin = (typeof ACOES)[number];

const texto = (min: number, max: number) => z.string().trim().min(min).max(max);

export const CandidaturaSchema = z.object({
  nome: texto(3, 120),
  whatsapp: z
    .string()
    .transform((s) => s.replace(/\D/g, ''))
    .pipe(z.string().min(10).max(13)),
  email: z.string().trim().toLowerCase().email().max(255),
  cidade: texto(2, 80),
  uf: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  perfil: z.enum(PERFIS),
  segmento: z.enum(SEGMENTOS),
  redeSocial: texto(1, 120).optional(),
  seguidores: z.number().int().min(0).optional(),
  planoDivulgacao: texto(20, 1000),
  jaUsa: z.boolean(),
  apelido: z.string().max(60),
  aceitouTermos: z.literal(true),
  // Honeypot: escondido no formulário; só robôs preenchem.
  site: z.string().optional(),
});
export type CandidaturaInput = z.infer<typeof CandidaturaSchema>;

// "aprovados" agrupa aprovado, pausado e encerrado.
export const ABAS = ['pendentes', 'aprovados', 'recusados'] as const;
export type Aba = (typeof ABAS)[number];

export const ListaAdminQuerySchema = z.object({ aba: z.enum(ABAS) });
export const AcaoParamsSchema = z.object({ id: z.string().uuid(), acao: z.enum(ACOES) });
export const IdParamsSchema = z.object({ id: z.string().uuid() });
export const AcaoBodySchema = z.object({ motivo: z.string().trim().max(500).optional() });

// Aviso na tela Hoje: 'convite' é quem ainda não se candidatou; as demais são o status da candidatura.
export const SITUACOES_AVISO = ['convite', ...STATUS] as const;
export type SituacaoAviso = (typeof SITUACOES_AVISO)[number];
export const FecharAvisoSchema = z.object({ situacao: z.enum(SITUACOES_AVISO) });
export interface AvisoHoje {
  /** Última situação fechada pela dona. O aviso só volta quando a situação for outra. */
  fechado: SituacaoAviso | null;
}

export const ApelidoParamsSchema = z.object({ apelido: z.string().min(1).max(60) });

export interface EmbaixadorAdmin {
  id: string;
  negocio: string | null;
  negocioId: string | null;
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
  status: StatusEmbaixador;
  motivoRecusa: string | null;
  decididoEm: string | null;
  criadoEm: string;
  avisoWhatsapp: string | null;
  /** Link de indicação (?ref). Só marca gente nova enquanto o status for aprovado. */
  link: string;
  cadastros: number;
  pagantes: number;
  ativos: number;
  /** Indicados ativos que deixam o plano grátis. */
  meta: number;
  gratuidade: Gratuidade | null;
  /** Tem os indicados ativos, mas a cortesia não volta sozinha: a equipe decide. */
  precisaConceder: boolean;
}

export interface MinhaCandidatura {
  status: StatusEmbaixador;
  apelido: string;
}

export interface PainelEmbaixador {
  status: 'aprovado' | 'pausado';
  /** Código e link ficam nulos enquanto a participação estiver pausada. */
  apelido: string | null;
  link: string | null;
  cadastros: number;
  pagantes: number;
  ativos: number;
  meta: number;
  gratuidade: Gratuidade | null;
  descontoPercentual: number;
  diasTolerancia: number;
}
