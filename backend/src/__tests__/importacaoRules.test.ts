import { it, expect } from 'vitest';
import {
  lerAniversario, prepararLinha, barrada, camposACompletar,
} from '../modules/importacaoClientes/importacao.rules.js';
import type { DadosLinha } from '../modules/importacaoClientes/importacao.types.js';

const HOJE = new Date('2026-12-25T12:00:00Z');

it.each([
  ['15/03/1990', '1990-03-15'], ['15-03-1990', '1990-03-15'], ['1990-03-15', '1990-03-15'],
  ['5/3/90', '1990-03-05'], ['05/03/26', '2026-03-05'], ['05/03/27', '1927-03-05'],
])('lerAniversario(%s) = %s', (t, ymd) => expect(lerAniversario(t, HOJE)).toEqual({ ymd, motivo: null }));

it('aniversário sem ano', () => expect(lerAniversario('15/03', HOJE)).toEqual({ ymd: null, motivo: 'aniversario_sem_ano' }));

it.each(['31/02/1990', 'ontem', '1990-13-01', '15/03/2027', '01/01/1899'])('aniversário inválido: %s', (t) =>
  expect(lerAniversario(t, HOJE)).toEqual({ ymd: null, motivo: 'aniversario_invalido' }));

it('vazio não é problema', () => {
  expect(lerAniversario('  ', HOJE)).toEqual({ ymd: null, motivo: null });
  expect(lerAniversario(undefined, HOJE)).toEqual({ ymd: null, motivo: null });
});

it('normaliza o telefone e corta o nome em 255', () => {
  const { dados, motivos } = prepararLinha({ linha: 2, nome: ' Ana '.padEnd(300, 'a'), telefone: '(11) 98765-4321' }, HOJE);
  expect(motivos).toEqual([]);
  expect(dados.telefone).toBe('5511987654321');
  expect(dados.nome.length).toBe(255);
  expect(dados.nome.startsWith('Ana ')).toBe(true);
});

it('junta espaços repetidos do nome', () => {
  expect(prepararLinha({ linha: 2, nome: '  Ana   Maria ', telefone: '11987654321' }, HOJE).dados.nome).toBe('Ana Maria');
});

it('junta os motivos da linha e deixa nulo o campo com problema', () => {
  const { dados, motivos } = prepararLinha({ linha: 3, nome: 'A', telefone: '123', email: 'x@', aniversario: '15/03' }, HOJE);
  expect(motivos).toEqual(['sem_nome', 'telefone_invalido', 'email_invalido', 'aniversario_sem_ano']);
  expect(dados.email).toBeNull();
  expect(dados.aniversario).toBeNull();
  expect(dados.telefone).toBe('');
});

it('sem telefone', () => expect(prepararLinha({ linha: 4, nome: 'Bia', telefone: ' ' }, HOJE).motivos).toEqual(['sem_telefone']));

it('campos opcionais vazios viram null', () => {
  const { dados } = prepararLinha({ linha: 5, nome: 'Bia', telefone: '11987654321', email: ' ', endereco: '', observacoes: '  ' }, HOJE);
  expect(dados).toEqual({ nome: 'Bia', telefone: '5511987654321', email: null, aniversario: null, endereco: null, observacoes: null });
});

it('corta o endereço em 500', () => {
  expect(prepararLinha({ linha: 5, nome: 'Bia', telefone: '11987654321', endereco: 'r'.repeat(600) }, HOJE).dados.endereco!.length).toBe(500);
});

it('só nome, telefone e telefone inválido barram sempre', () => {
  expect(barrada(['email_invalido', 'aniversario_sem_ano'], true)).toBe(false);
  expect(barrada(['email_invalido'], false)).toBe(true);
  expect(barrada(['telefone_invalido'], true)).toBe(true);
  expect(barrada([], false)).toBe(false);
});

it('completa só o que está vazio e acrescenta as observações', () => {
  const ex = { id: 'c1', email: 'ana@x.com', birthDate: null, address: '', notes: 'Alérgica', importacaoId: null };
  const dados: DadosLinha = { nome: 'Ana', telefone: '5511987654321', email: 'outra@x.com', aniversario: '1990-03-15', endereco: 'Rua A', observacoes: 'Total gasto: R$ 350,00' };
  expect(camposACompletar(ex, dados)).toEqual({ birthDate: '1990-03-15', address: 'Rua A', notes: 'Alérgica\nTotal gasto: R$ 350,00' });
});

it('não repete observação que já está lá e respeita 1000 caracteres', () => {
  const dados: DadosLinha = { nome: 'Ana', telefone: '5511987654321', email: null, aniversario: null, endereco: null, observacoes: 'Obs' };
  expect(camposACompletar({ id: 'c1', email: null, birthDate: null, address: null, notes: 'Obs', importacaoId: null }, dados)).toBeNull();
  const longa = { ...dados, observacoes: 'x'.repeat(50) };
  expect(camposACompletar({ id: 'c1', email: null, birthDate: null, address: null, notes: 'y'.repeat(990), importacaoId: null }, longa)!.notes!.length).toBe(1000);
});

it('observação sem nota anterior entra sozinha', () => {
  const dados: DadosLinha = { nome: 'Ana', telefone: '5511987654321', email: null, aniversario: null, endereco: null, observacoes: 'Obs' };
  expect(camposACompletar({ id: 'c1', email: null, birthDate: null, address: null, notes: null, importacaoId: null }, dados)).toEqual({ notes: 'Obs' });
});
