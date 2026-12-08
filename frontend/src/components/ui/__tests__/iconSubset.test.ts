import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import naFonte from '@/assets/fonts/material-symbols-subset.json';

// A fonte de ícones é reduzida aos ícones usados (scripts/subset-icons.py). Este teste garante
// que nenhum ícone usado no código ficou fora dela — senão ele aparece como texto ("check_circle").

const SRC = path.resolve(__dirname, '../../..');
const TODOS = new Set<string>(
  readFileSync(path.resolve(SRC, '../node_modules/material-symbols/index.d.ts'), 'utf-8').match(/"[a-z0-9_]+"/g)!.map((s) => s.slice(1, -1)),
);

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = path.join(dir, nome);
    if (statSync(caminho).isDirectory()) return nome === '__tests__' ? [] : arquivos(caminho);
    return /\.tsx?$/.test(nome) ? [caminho] : [];
  });
}

describe('fonte de ícones reduzida', () => {
  it('contém todos os ícones citados no código', () => {
    const presentes = new Set<string>(naFonte);
    const faltando = new Set<string>();
    for (const arquivo of arquivos(SRC)) {
      const codigo = readFileSync(arquivo, 'utf-8');
      // Qualquer texto entre aspas que seja nome de ícone da lista do pacote...
      for (const [, nome] of codigo.matchAll(/['"`]([a-z0-9_]+)['"`]/g)) {
        if (TODOS.has(nome) && !presentes.has(nome)) faltando.add(nome);
      }
      // ...e, como essa lista é incompleta, todo nome passado direto ao <Icon> ou em campos
      // "icone"/"icon", mesmo que não esteja nela (ex.: "auto_awesome").
      for (const [, nome] of codigo.matchAll(/(?:<Icon\b[^>]*?\bname=|\bicone?:\s*)['"]([a-z0-9_]+)['"]/g)) {
        if (!presentes.has(nome)) faltando.add(nome);
      }
    }
    expect([...faltando], 'Rode: python scripts/subset-icons.py').toEqual([]);
  });
});
