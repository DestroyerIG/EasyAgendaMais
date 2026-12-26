import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/api', () => ({ default: api }));

import {
  sugerirMapeamento, podeAvancar, montarLinhas, csvComProblema, ROTULO_MOTIVO,
  previaImportacao, criarImportacao, gravarLote, ultimaImportacao, desfazerImportacao,
} from '@/lib/importacaoClientes';

beforeEach(() => vi.clearAllMocks());

describe('sugerirMapeamento', () => {
  it('reconhece os nomes comuns, sem acento nem maiúscula', () => {
    expect(sugerirMapeamento(['Cliente', 'Celular', 'E-mail', 'Data de Nascimento', 'Total gasto']))
      .toEqual(['nome', 'telefone', 'email', 'aniversario', 'ignorar']);
    expect(sugerirMapeamento(['NOME COMPLETO', 'whatsapp', 'email', 'ANIVERSÁRIO', 'Endereço', 'Obs']))
      .toEqual(['nome', 'telefone', 'email', 'aniversario', 'endereco', 'observacoes']);
  });

  it('só a primeira coluna de cada campo, menos nome e sobrenome', () => {
    expect(sugerirMapeamento(['Nome', 'Sobrenome', 'Telefone', 'Celular']))
      .toEqual(['nome', 'nome', 'telefone', 'ignorar']);
  });
});

it('podeAvancar exige nome e telefone', () => {
  expect(podeAvancar(['nome', 'telefone'])).toBe(true);
  expect(podeAvancar(['nome', 'ignorar'])).toBe(false);
  expect(podeAvancar(['ignorar', 'telefone'])).toBe(false);
});

describe('montarLinhas', () => {
  it('junta nome e sobrenome e monta as observações com o nome da coluna', () => {
    const cab = ['Nome', 'Sobrenome', 'Celular', 'Obs', 'Total gasto', 'Última visita'];
    const r = montarLinhas(cab, [['Ana', 'Souza', '11987654321', 'Alérgica', 'R$ 350,00', '']], ['nome', 'nome', 'telefone', 'observacoes', 'juntar_obs', 'juntar_obs']);
    expect(r).toEqual([{ linha: 2, nome: 'Ana Souza', telefone: '11987654321', observacoes: 'Alérgica\nTotal gasto: R$ 350,00' }]);
  });

  it('numera as linhas como na planilha e deixa de fora campos vazios', () => {
    const r = montarLinhas(['Nome', 'Celular', 'E-mail'], [['Ana', '1', ''], ['Bia', '2', 'b@x.com']], ['nome', 'telefone', 'email']);
    expect(r).toEqual([{ linha: 2, nome: 'Ana', telefone: '1' }, { linha: 3, nome: 'Bia', telefone: '2', email: 'b@x.com' }]);
  });
});

it('csvComProblema tem BOM, ponto e vírgula e a coluna Problema', () => {
  const csv = csvComProblema([{ linha: 5, motivos: ['telefone_invalido', 'email_invalido'], original: ['Ana; Maria', '123'] }], ['Nome', 'Celular']);
  expect(csv).toBe('\ufeffNome;Celular;Problema\r\n"Ana; Maria";123;Telefone inválido, E-mail inválido\r\n');
});

it('ROTULO_MOTIVO em palavras simples', () => {
  expect(ROTULO_MOTIVO.aniversario_sem_ano).toBe('Aniversário sem ano');
});

describe('API', () => {
  it('chama as rotas da importação', async () => {
    api.post.mockResolvedValue({ data: 'ok' });
    api.get.mockResolvedValue({ data: null });
    const linhas = [{ linha: 2, nome: 'Ana', telefone: '1' }];
    await previaImportacao(linhas);
    expect(api.post).toHaveBeenLastCalledWith('/importacoes-clientes/previa', { linhas });
    await criarImportacao('a.xlsx', 10);
    expect(api.post).toHaveBeenLastCalledWith('/importacoes-clientes', { arquivo: 'a.xlsx', totalLinhas: 10 });
    await gravarLote('i1', linhas, true);
    expect(api.post).toHaveBeenLastCalledWith('/importacoes-clientes/i1/lote', { linhas, aceitarSemCampo: true });
    await desfazerImportacao('i1');
    expect(api.post).toHaveBeenLastCalledWith('/importacoes-clientes/i1/desfazer');
    expect(await ultimaImportacao()).toBeNull();
    expect(api.get).toHaveBeenCalledWith('/importacoes-clientes/ultima');
  });
});

it('montarLinhas corta os textos nos limites do cadastro', () => {
  const r = montarLinhas(['Nome', 'Celular', 'E-mail', 'Endereço', 'Obs', 'Extra'],
    [['n'.repeat(300), '1', 'e'.repeat(300), 'r'.repeat(600), 'o'.repeat(900), 'x'.repeat(5000)]],
    ['nome', 'telefone', 'email', 'endereco', 'observacoes', 'juntar_obs']);
  expect(r[0].nome).toHaveLength(255);
  expect(r[0].email).toHaveLength(255);
  expect(r[0].endereco).toHaveLength(500);
  expect(r[0].observacoes).toHaveLength(1000);
});
