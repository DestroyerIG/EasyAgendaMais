// Lê a planilha da dona no próprio navegador: o arquivo não sobe para o servidor, só as linhas.
// A SheetJS (pesada) é carregada aqui dentro, só quando a dona abre um arquivo.
import type { CellObject, WorkSheet } from 'xlsx';

export const LIMITE_LINHAS = 5000;
export const LIMITE_BYTES = 10 * 1024 * 1024;
export const TAMANHO_LOTE = 500;

const ERRO_TAMANHO = 'O arquivo passa de 10 MB. Divida a planilha e suba em partes.';
const ERRO_LINHAS = 'A planilha tem mais de 5.000 clientes. Divida em partes e suba uma de cada vez.';
const ERRO_VAZIA = 'Não achamos dados nesta planilha.';
const ERRO_TIPO = 'Este tipo de arquivo não é aceito. Use .xlsx, .xls ou .csv.';

const lerBytes = (f: File): Promise<ArrayBuffer> =>
  typeof f.arrayBuffer === 'function'
    ? f.arrayBuffer()
    : new Promise((ok, falha) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as ArrayBuffer);
      r.onerror = () => falha(r.error);
      r.readAsArrayBuffer(f);
    });

/** CSV do Excel brasileiro costuma vir em Windows-1252; os outros, em UTF-8. */
const decodificar = (bytes: ArrayBuffer): string => {
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes);
  }
  return texto.replace(/^\ufeff/, '');
};

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** Texto da célula como a dona vê, com dois cuidados: data vira aaaa-mm-dd e número inteiro não vira 5,51E+12. */
const textoDaCelula = (c: CellObject | undefined): string => {
  if (!c || c.v === undefined || c.v === null) return '';
  if (c.t === 'd' && c.v instanceof Date) {
    const d = c.v;
    return `${d.getUTCFullYear()}-${doisDigitos(d.getUTCMonth() + 1)}-${doisDigitos(d.getUTCDate())}`;
  }
  // Inteiro que o Excel mostraria em notação científica (telefone): todos os dígitos. Os outros mantêm o formato (R$, %).
  if (c.t === 'n' && typeof c.v === 'number' && Number.isInteger(c.v) && (!c.w || /e[+-]/i.test(c.w))) return String(c.v);
  return String(c.w ?? c.v).trim();
};

const tabela = (ws: WorkSheet, decodeRange: (r: string) => { s: { r: number; c: number }; e: { r: number; c: number } }, encodeCell: (a: { r: number; c: number }) => string): string[][] => {
  if (!ws['!ref']) return [];
  const faixa = decodeRange(ws['!ref']);
  const linhas: string[][] = [];
  for (let r = faixa.s.r; r <= faixa.e.r; r++) {
    const linha: string[] = [];
    for (let c = faixa.s.c; c <= faixa.e.c; c++) linha.push(textoDaCelula(ws[encodeCell({ r, c })] as CellObject | undefined));
    linhas.push(linha);
  }
  return linhas;
};

export async function lerPlanilha(arquivo: File): Promise<{ cabecalho: string[]; linhas: string[][] }> {
  const ext = arquivo.name.toLowerCase().split('.').pop() ?? '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) throw new Error(ERRO_TIPO);
  if (arquivo.size > LIMITE_BYTES) throw new Error(ERRO_TAMANHO);

  const XLSX = await import('xlsx');
  const bytes = await lerBytes(arquivo);
  // CSV entra como texto puro (raw): "011..." mantém o zero e "15/03/1990" não vira data americana.
  const wb = ext === 'csv'
    ? XLSX.read(decodificar(bytes), { type: 'string', raw: true })
    : XLSX.read(bytes, { type: 'array', cellDates: true, UTC: true });

  for (const nome of wb.SheetNames) {
    const todas = tabela(wb.Sheets[nome], XLSX.utils.decode_range, XLSX.utils.encode_cell)
      .filter((l) => l.some((v) => v !== ''));
    if (!todas.length) continue;
    const [cabecalho, ...linhas] = todas;
    if (linhas.length > LIMITE_LINHAS) throw new Error(ERRO_LINHAS);
    // Corta as colunas vazias do fim, que o Excel às vezes conta como usadas.
    let largura = cabecalho.length;
    while (largura > 0 && cabecalho[largura - 1] === '' && linhas.every((l) => !l[largura - 1])) largura--;
    return { cabecalho: cabecalho.slice(0, largura), linhas: linhas.map((l) => l.slice(0, largura)) };
  }
  throw new Error(ERRO_VAZIA);
}
