import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { caminhoValido, type Area } from './arquivos.rules.js';

/**
 * Pasta raiz das fotos: UPLOAD_DIR (na VPS, um volume do EasyPanel, ex.: /data/uploads).
 * Sem a variável, ./uploads na pasta do backend (desenvolvimento).
 */
export const pastaRaiz = (): string => path.resolve(process.env.UPLOAD_DIR || 'uploads');

/** Caminho no disco. Lança se o caminho sair da área (defesa além da validação da rota). */
export function noDisco(area: Area, caminho: string): string {
  if (!caminhoValido(caminho)) throw new Error('Caminho de arquivo inválido');
  const pastaArea = path.join(pastaRaiz(), area);
  const completo = path.resolve(pastaArea, caminho);
  if (!completo.startsWith(pastaArea + path.sep)) throw new Error('Caminho de arquivo inválido');
  return completo;
}

export const arquivosStorage = {
  /** Grava inteiro ou nada: escreve num temporário e renomeia. */
  async gravar(area: Area, caminho: string, conteudo: Buffer): Promise<void> {
    const destino = noDisco(area, caminho);
    await mkdir(path.dirname(destino), { recursive: true });
    const temporario = `${destino}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporario, conteudo, { flag: 'wx' });
      await rename(temporario, destino);
    } catch (erro) {
      await rm(temporario, { force: true });
      throw erro;
    }
  },

  /** Apaga; arquivo que já não existe não é erro. */
  async remover(area: Area, caminho: string): Promise<void> {
    await rm(noDisco(area, caminho), { force: true });
  },
};
