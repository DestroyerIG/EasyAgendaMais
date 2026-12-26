import api from '@/lib/api';

// Importação de clientes por planilha. Espelha backend/src/modules/importacaoClientes/importacao.types.ts.

export type Motivo =
  | 'sem_nome' | 'sem_telefone' | 'telefone_invalido'
  | 'email_invalido' | 'aniversario_invalido' | 'aniversario_sem_ano';

/** Sem estes a cliente não entra; os outros deixam importar sem o campo, se a dona aceitar. */
export const MOTIVOS_QUE_BARRAM: Motivo[] = ['sem_nome', 'sem_telefone', 'telefone_invalido'];

export const ROTULO_MOTIVO: Record<Motivo, string> = {
  sem_nome: 'Sem nome',
  sem_telefone: 'Sem telefone',
  telefone_invalido: 'Telefone inválido',
  email_invalido: 'E-mail inválido',
  aniversario_invalido: 'Data de aniversário inválida',
  aniversario_sem_ano: 'Aniversário sem ano',
};

export interface LinhaImport {
  linha: number; nome: string; telefone: string;
  email?: string; aniversario?: string; endereco?: string; observacoes?: string;
}

export type StatusLinha = 'nova' | 'existe' | 'repetida' | 'problema';
export interface ResultadoLinha { linha: number; status: StatusLinha; motivos: Motivo[]; telefone: string | null }
export interface ResultadoLote {
  cadastradas: number; completadas: number; repetidas: number; comProblema: number; linhas: ResultadoLinha[];
}
export interface UltimaImportacao {
  id: string; arquivo: string; criadaEm: string; cadastradas: number; completadas: number; comProblema: number;
  desfeitaEm: string | null; podeDesfazer: boolean;
}

export type Campo = 'nome' | 'telefone' | 'email' | 'aniversario' | 'endereco' | 'observacoes' | 'juntar_obs' | 'ignorar';

export const ROTULO_CAMPO: Record<Campo, string> = {
  nome: 'Nome',
  telefone: 'Telefone',
  email: 'E-mail',
  aniversario: 'Aniversário',
  endereco: 'Endereço',
  observacoes: 'Observações',
  juntar_obs: 'Juntar nas observações',
  ignorar: 'Não importar',
};

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

const NOMES: Array<[Campo, string[]]> = [
  ['nome', ['nome', 'cliente', 'nome do cliente', 'nome da cliente', 'nome completo', 'sobrenome']],
  ['telefone', ['telefone', 'celular', 'whatsapp', 'fone', 'contato', 'telefone 1', 'celular 1', 'tel']],
  ['email', ['e-mail', 'email']],
  ['aniversario', ['aniversario', 'nascimento', 'data de nascimento', 'data nasc', 'data nascimento', 'dt nascimento']],
  ['endereco', ['endereco', 'rua', 'logradouro']],
  ['observacoes', ['observacao', 'observacoes', 'obs', 'anotacoes', 'anotacao']],
];

/** Sugere o campo de cada coluna pelo nome do cabeçalho. */
export function sugerirMapeamento(cabecalho: string[]): Campo[] {
  const usados = new Set<Campo>();
  let nomes = 0;
  return cabecalho.map((h) => {
    const t = semAcento(h);
    const achado = NOMES.find(([, lista]) => lista.includes(t))?.[0];
    if (!achado) return 'ignorar';
    if (achado === 'nome') {
      if (nomes >= 2) return 'ignorar';
      nomes++;
      return 'nome';
    }
    if (usados.has(achado)) return 'ignorar';
    usados.add(achado);
    return achado;
  });
}

export const podeAvancar = (m: Campo[]): boolean => m.includes('nome') && m.includes('telefone');

/** Os mesmos limites do cadastro: uma célula enorme não derruba o lote inteiro no servidor. */
const LIMITE = { nome: 255, telefone: 50, email: 255, aniversario: 50, endereco: 500, observacoes: 1000 } as const;

/** Monta as linhas que vão ao servidor. `linha` é o número na planilha (o cabeçalho é a 1). */
export function montarLinhas(cabecalho: string[], linhas: string[][], m: Campo[]): LinhaImport[] {
  return linhas.map((valores, i) => {
    const de = (campo: Campo) => m.flatMap((c, j) => (c === campo && (valores[j] ?? '').trim() ? [(valores[j] ?? '').trim()] : []));
    const l: LinhaImport = {
      linha: i + 2,
      nome: de('nome').join(' ').slice(0, LIMITE.nome),
      telefone: (de('telefone')[0] ?? '').slice(0, LIMITE.telefone),
    };
    const um = (campo: 'email' | 'aniversario' | 'endereco') => de(campo)[0]?.slice(0, LIMITE[campo]);
    const email = um('email'); if (email) l.email = email;
    const aniv = um('aniversario'); if (aniv) l.aniversario = aniv;
    const end = um('endereco'); if (end) l.endereco = end;
    const obs = [
      ...de('observacoes'),
      ...m.flatMap((c, j) => (c === 'juntar_obs' && (valores[j] ?? '').trim() ? [`${cabecalho[j]}: ${(valores[j] ?? '').trim()}`] : [])),
    ];
    if (obs.length) l.observacoes = obs.join('\n').slice(0, LIMITE.observacoes);
    return l;
  });
}

const celulaCsv = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Planilha (CSV para o Excel brasileiro) com as linhas que não entraram e o motivo. */
export function csvComProblema(linhas: { linha: number; motivos: Motivo[]; original: string[] }[], cabecalho: string[]): string {
  const corpo = [
    [...cabecalho, 'Problema'],
    ...linhas.map((l) => [...cabecalho.map((_, j) => l.original[j] ?? ''), l.motivos.map((m) => ROTULO_MOTIVO[m]).join(', ')]),
  ];
  return `\ufeff${corpo.map((l) => l.map(celulaCsv).join(';')).join('\r\n')}\r\n`;
}

export const previaImportacao = async (linhas: LinhaImport[]) =>
  (await api.post<ResultadoLinha[]>('/importacoes-clientes/previa', { linhas })).data;
export const criarImportacao = async (arquivo: string, totalLinhas: number) =>
  (await api.post<{ id: string }>('/importacoes-clientes', { arquivo, totalLinhas })).data;
export const gravarLote = async (id: string, linhas: LinhaImport[], aceitarSemCampo: boolean) =>
  (await api.post<ResultadoLote>(`/importacoes-clientes/${id}/lote`, { linhas, aceitarSemCampo })).data;
export const ultimaImportacao = async () =>
  (await api.get<UltimaImportacao | null>('/importacoes-clientes/ultima')).data;
export const desfazerImportacao = async (id: string) =>
  (await api.post<{ removidas: number; ficaram: number }>(`/importacoes-clientes/${id}/desfazer`)).data;
