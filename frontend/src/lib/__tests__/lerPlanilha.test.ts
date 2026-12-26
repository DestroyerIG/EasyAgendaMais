import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { lerPlanilha, LIMITE_BYTES } from '@/lib/lerPlanilha';

const xlsx = (ws: XLSX.WorkSheet, nome = 'clientes.xlsx'): File => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Clientes');
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([bytes], nome);
};

describe('lerPlanilha', () => {
  it('telefone que o Excel guardou como número chega com todos os dígitos', async () => {
    const ws = XLSX.utils.aoa_to_sheet([['Nome', 'Celular'], ['Ana', 5511987654321]]);
    const r = await lerPlanilha(xlsx(ws));
    expect(r).toEqual({ cabecalho: ['Nome', 'Celular'], linhas: [['Ana', '5511987654321']] });
  });

  it('data nativa do Excel em formato americano vira aaaa-mm-dd certo', async () => {
    const ws = XLSX.utils.aoa_to_sheet([['Nome', 'Nascimento'], ['Ana', new Date(Date.UTC(1990, 2, 15))]], { cellDates: true, UTC: true });
    ws['B2'].z = 'm/d/yy';
    const r = await lerPlanilha(xlsx(ws));
    expect(r.linhas).toEqual([['Ana', '1990-03-15']]);
  });

  it('CSV do Excel brasileiro: Windows-1252 e ponto e vírgula', async () => {
    const texto = 'Nome;Celular;Nascimento\nConcei\u00e7\u00e3o;011987654321;15/03/1990\n';
    const bytes = Uint8Array.from(texto, (c) => c.charCodeAt(0));
    const r = await lerPlanilha(new File([bytes], 'clientes.csv'));
    expect(r).toEqual({ cabecalho: ['Nome', 'Celular', 'Nascimento'], linhas: [['Conceição', '011987654321', '15/03/1990']] });
  });

  it('CSV em UTF-8 com BOM e vírgula', async () => {
    const r = await lerPlanilha(new File(['\ufeffNome,Telefone\nJoão,11987654321\n'], 'c.csv'));
    expect(r).toEqual({ cabecalho: ['Nome', 'Telefone'], linhas: [['João', '11987654321']] });
  });

  it('linhas vazias somem e o cabeçalho é a primeira linha com valor', async () => {
    const ws = XLSX.utils.aoa_to_sheet([[], ['', ''], ['Nome', 'Celular'], ['Ana', '11987654321'], ['', ''], ['Bia', '11912345678']]);
    const r = await lerPlanilha(xlsx(ws));
    expect(r).toEqual({ cabecalho: ['Nome', 'Celular'], linhas: [['Ana', '11987654321'], ['Bia', '11912345678']] });
  });

  it('arquivo grande demais', async () => {
    const f = new File(['x'], 'grande.xlsx');
    Object.defineProperty(f, 'size', { value: LIMITE_BYTES + 1 });
    await expect(lerPlanilha(f)).rejects.toThrow('O arquivo passa de 10 MB. Divida a planilha e suba em partes.');
  });

  it('mais de 5.000 clientes', async () => {
    const linhas = Array.from({ length: 5001 }, (_, i) => `Cliente ${i},11987654321`).join('\n');
    await expect(lerPlanilha(new File([`Nome,Telefone\n${linhas}`], 'c.csv')))
      .rejects.toThrow('A planilha tem mais de 5.000 clientes. Divida em partes e suba uma de cada vez.');
  });

  it('5.000 clientes passa', async () => {
    const linhas = Array.from({ length: 5000 }, (_, i) => `Cliente ${i},11987654321`).join('\n');
    expect((await lerPlanilha(new File([`Nome,Telefone\n${linhas}`], 'c.csv'))).linhas).toHaveLength(5000);
  });

  it('planilha sem dados', async () => {
    await expect(lerPlanilha(new File(['\n\n'], 'c.csv'))).rejects.toThrow('Não achamos dados nesta planilha.');
  });

  it('tipo de arquivo não aceito', async () => {
    await expect(lerPlanilha(new File(['x'], 'foto.png'))).rejects.toThrow('Este tipo de arquivo não é aceito. Use .xlsx, .xls ou .csv.');
  });
});

it('número com formato fora do telefone mantém o formato', async () => {
  const ws = XLSX.utils.aoa_to_sheet([['Nome', 'Celular', 'Desconto'], ['Ana', 11987654321, 1]]);
  ws['C2'].z = '0%';
  const r = await lerPlanilha(xlsx(ws));
  expect(r.linhas).toEqual([['Ana', '11987654321', '100%']]);
});
