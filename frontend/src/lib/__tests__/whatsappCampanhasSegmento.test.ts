import { it, expect } from 'vitest';
import { rotuloSegmento, NOME_CURTO_SEGMENTO, ROTULO_SEGMENTO } from '@/lib/whatsappCampanhas';
import { termosDe, type Vocabulario } from '@/lib/vocabulario';

const BARBEARIA: Vocabulario = {
  segmento: 'barbearia',
  profissional: { singular: 'barbeiro', plural: 'barbeiros', genero: 'm' },
  cliente: { singular: 'cliente', plural: 'clientes', genero: 'm' },
  negocio: { singular: 'barbearia', plural: 'barbearias', genero: 'f' },
};

it('segmento das importadas que ainda não agendaram', () => {
  expect(Object.keys(ROTULO_SEGMENTO)).toContain('importadas');
  expect(rotuloSegmento('importadas', termosDe(null))).toBe('Clientes importadas que ainda não agendaram');
  expect(NOME_CURTO_SEGMENTO.importadas).toBe('Importadas');
});

it('no masculino vira importados', () => {
  expect(rotuloSegmento('importadas', termosDe(BARBEARIA))).toBe('Clientes importados que ainda não agendaram');
});
