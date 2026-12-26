import { z } from 'zod';

/** Limites da importação por planilha (o site confere antes; o servidor confere de novo). */
export const LIMITE_LINHAS_ARQUIVO = 5000;
export const LIMITE_LINHAS_LOTE = 500;

const texto = z.string().max(2000);

export const LinhaImportSchema = z.object({
  linha: z.number().int().min(1),
  nome: texto,
  telefone: texto,
  email: texto.optional(),
  aniversario: texto.optional(),
  endereco: texto.optional(),
  observacoes: texto.optional(),
});
export type LinhaImport = z.infer<typeof LinhaImportSchema>;

export const PreviaSchema = z.object({
  linhas: z.array(LinhaImportSchema).min(1).max(LIMITE_LINHAS_LOTE),
});

export const LoteSchema = z.object({
  linhas: z.array(LinhaImportSchema).min(1).max(LIMITE_LINHAS_LOTE),
  aceitarSemCampo: z.boolean().default(false),
});

export const NovaImportacaoSchema = z.object({
  arquivo: z.string().trim().min(1).max(255),
  totalLinhas: z.number().int().min(1).max(LIMITE_LINHAS_ARQUIVO),
});

export type Motivo =
  | 'sem_nome' | 'sem_telefone' | 'telefone_invalido'
  | 'email_invalido' | 'aniversario_invalido' | 'aniversario_sem_ano';

/** Sem estes a cliente não entra; os outros deixam importar sem o campo, se a dona aceitar. */
export const MOTIVOS_QUE_BARRAM: Motivo[] = ['sem_nome', 'sem_telefone', 'telefone_invalido'];

export interface DadosLinha {
  nome: string;
  /** Telefone normalizado ('' quando não deu para normalizar). */
  telefone: string;
  email: string | null;
  /** aaaa-mm-dd */
  aniversario: string | null;
  endereco: string | null;
  observacoes: string | null;
}

export interface ClienteExistente {
  id: string;
  email: string | null;
  /** aaaa-mm-dd */
  birthDate: string | null;
  address: string | null;
  notes: string | null;
  importacaoId: string | null;
}

export type StatusLinha = 'nova' | 'existe' | 'repetida' | 'problema';

export interface ResultadoLinha {
  linha: number;
  status: StatusLinha;
  motivos: Motivo[];
  telefone: string | null;
}
