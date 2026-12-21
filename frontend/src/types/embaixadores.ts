// Espelha backend/src/modules/embaixadores/embaixadores.types.ts.

export type StatusEmbaixador = 'pendente' | 'aprovado' | 'recusado' | 'pausado' | 'encerrado';
export type PerfilEmbaixador = 'dono' | 'profissional' | 'influenciador' | 'educador' | 'outro';
export type SegmentoEmbaixador = 'barbearia' | 'salao' | 'nail' | 'estetica' | 'cilios_sobrancelhas' | 'outro';
export type AcaoEmbaixador = 'aprovar' | 'recusar' | 'pausar' | 'encerrar' | 'reativar';

export const PERFIS: ReadonlyArray<{ valor: PerfilEmbaixador; rotulo: string }> = [
  { valor: 'dono', rotulo: 'Dono(a) de negócio' },
  { valor: 'profissional', rotulo: 'Profissional' },
  { valor: 'influenciador', rotulo: 'Influenciador(a)' },
  { valor: 'educador', rotulo: 'Educador(a) / cursos' },
  { valor: 'outro', rotulo: 'Outro' },
];

export const SEGMENTOS: ReadonlyArray<{ valor: SegmentoEmbaixador; rotulo: string }> = [
  { valor: 'barbearia', rotulo: 'Barbearia' },
  { valor: 'salao', rotulo: 'Salão de beleza' },
  { valor: 'nail', rotulo: 'Nail designer' },
  { valor: 'estetica', rotulo: 'Estética' },
  { valor: 'cilios_sobrancelhas', rotulo: 'Cílios e sobrancelhas' },
  { valor: 'outro', rotulo: 'Outro' },
];

export interface DadosCandidatura {
  nome: string;
  whatsapp: string;
  email: string;
  cidade: string;
  uf: string;
  perfil: PerfilEmbaixador;
  segmento: SegmentoEmbaixador;
  redeSocial?: string;
  seguidores?: number;
  planoDivulgacao: string;
  jaUsa: boolean;
  apelido: string;
  aceitouTermos: true;
  site: string;
}

export interface MinhaCandidatura {
  status: StatusEmbaixador;
  apelido: string;
}

/** Situação mostrada no aviso da tela Hoje: 'convite' é quem ainda não se candidatou. */
export type SituacaoAviso = 'convite' | StatusEmbaixador;

/** Espelha Gratuidade de backend/src/modules/cortesias/gratuidade.rules.ts. */
export interface Gratuidade {
  situacao: 'inicial' | 'automatica' | 'repor' | 'sem_prazo' | 'pausada' | 'terminou' | 'encerrada';
  /** Null em `automatica` e `sem_prazo`. */
  fim: string | null;
}

export interface PainelEmbaixador {
  status: 'aprovado' | 'pausado';
  /** Código e link vêm nulos com a participação pausada. */
  apelido: string | null;
  link: string | null;
  cadastros: number;
  pagantes: number;
  /** Indicados com a assinatura em dia. */
  ativos: number;
  /** Indicados ativos que deixam o plano grátis. */
  meta: number;
  gratuidade: Gratuidade | null;
  descontoPercentual: number;
  diasTolerancia: number;
}
