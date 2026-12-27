import { describe, it, expect } from 'vitest';
import { numeroParaPareamento } from '../services/whatsapp/numeroPareamento.js';

describe('numeroParaPareamento', () => {
  it('aceita o número com DDI e tira o que não é dígito', () => {
    expect(numeroParaPareamento('+55 (83) 98120-4000')).toBe('5583981204000');
  });

  it('põe o 55 na frente de DDD + número', () => {
    expect(numeroParaPareamento('83981204000')).toBe('5583981204000');
    expect(numeroParaPareamento('(11) 3333-4444')).toBe('551133334444');
  });

  it('aceita DDI de outro país', () => {
    expect(numeroParaPareamento('+351 912 345 678')).toBe('351912345678');
  });

  it('recusa número curto, longo demais ou vazio', () => {
    expect(numeroParaPareamento('98120-4000')).toBeNull();
    expect(numeroParaPareamento('1234567890123456')).toBeNull();
    expect(numeroParaPareamento('')).toBeNull();
    expect(numeroParaPareamento(undefined)).toBeNull();
  });
});
