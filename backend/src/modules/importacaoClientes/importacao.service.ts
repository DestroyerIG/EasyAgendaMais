import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { importacaoRepository } from './importacao.repository.js';
import { barrada, camposACompletar, prepararLinha } from './importacao.rules.js';
import type { LinhaImport, ResultadoLinha } from './importacao.types.js';

const data = (ymd: string | null): Date | null => (ymd ? new Date(`${ymd}T00:00:00Z`) : null);

/** Por quanto tempo a última importação pode ser desfeita. */
const PRAZO_DESFAZER_MS = 7 * 86_400_000;

export interface UltimaImportacao {
  id: string;
  arquivo: string;
  criadaEm: string;
  cadastradas: number;
  completadas: number;
  comProblema: number;
  desfeitaEm: string | null;
  podeDesfazer: boolean;
}

const dentroDoPrazo = (criadaEm: Date, agora: Date) => agora.getTime() - criadaEm.getTime() < PRAZO_DESFAZER_MS;

export interface ResultadoLote {
  cadastradas: number;
  completadas: number;
  repetidas: number;
  comProblema: number;
  linhas: ResultadoLinha[];
}

export const importacaoService = {
  /** Mostra o que aconteceria com cada linha, sem gravar nada. */
  async previa(businessId: string, linhas: LinhaImport[], hoje: Date = new Date()): Promise<ResultadoLinha[]> {
    const mapa = await importacaoRepository.clientesPorTelefone(businessId);
    const vistos = new Set<string>();
    return linhas.map((l) => {
      const { dados, motivos } = prepararLinha(l, hoje);
      const telefone = dados.telefone || null;
      if (barrada(motivos, true)) return { linha: l.linha, status: 'problema', motivos, telefone };
      if (vistos.has(dados.telefone)) return { linha: l.linha, status: 'repetida', motivos, telefone };
      vistos.add(dados.telefone);
      return { linha: l.linha, status: mapa.has(dados.telefone) ? 'existe' : 'nova', motivos, telefone };
    });
  },

  async criar(businessId: string, userId: string, input: { arquivo: string; totalLinhas: number }): Promise<{ id: string }> {
    return prisma.clientImportacao.create({
      data: { businessId, userId, arquivo: input.arquivo, totalLinhas: input.totalLinhas },
      select: { id: true },
    });
  },

  /**
   * Grava um lote. Roda com uma trava por salão: duas abas importando ao mesmo tempo
   * não cadastram o mesmo telefone duas vezes.
   */
  async gravarLote(
    businessId: string, importacaoId: string,
    lote: { linhas: LinhaImport[]; aceitarSemCampo: boolean }, hoje: Date = new Date(),
  ): Promise<ResultadoLote> {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${businessId}))`;
      const imp = await tx.clientImportacao.findFirst({ where: { id: importacaoId, businessId, desfeitaEm: null }, select: { id: true } });
      if (!imp) throw new NotFoundError('Importação');

      const mapa = await importacaoRepository.clientesPorTelefone(businessId, tx);
      const vistos = new Set<string>();
      const novas: Prisma.ClientCreateManyInput[] = [];
      const r: ResultadoLote = { cadastradas: 0, completadas: 0, repetidas: 0, comProblema: 0, linhas: [] };

      for (const l of lote.linhas) {
        const { dados, motivos } = prepararLinha(l, hoje);
        const telefone = dados.telefone || null;
        if (barrada(motivos, lote.aceitarSemCampo)) {
          r.comProblema++;
          r.linhas.push({ linha: l.linha, status: 'problema', motivos, telefone });
          continue;
        }
        const existente = mapa.get(dados.telefone);
        if (vistos.has(dados.telefone) || existente?.importacaoId === importacaoId) {
          r.repetidas++;
          r.linhas.push({ linha: l.linha, status: 'repetida', motivos, telefone });
          continue;
        }
        vistos.add(dados.telefone);
        if (existente) {
          const campos = camposACompletar(existente, dados);
          if (campos) {
            const { birthDate, ...resto } = campos;
            await tx.client.update({
              where: { id: existente.id },
              data: { ...resto, ...(birthDate ? { birthDate: data(birthDate) } : {}) },
            });
            r.completadas++;
          }
          r.linhas.push({ linha: l.linha, status: 'existe', motivos, telefone });
          continue;
        }
        novas.push({
          businessId, name: dados.nome, phone: dados.telefone, email: dados.email, birthDate: data(dados.aniversario),
          address: dados.endereco, notes: dados.observacoes, importacaoId,
        });
        r.cadastradas++;
        r.linhas.push({ linha: l.linha, status: 'nova', motivos, telefone });
      }

      if (novas.length) await tx.client.createMany({ data: novas });
      await tx.clientImportacao.update({
        where: { id: importacaoId },
        data: {
          cadastradas: { increment: r.cadastradas }, completadas: { increment: r.completadas },
          repetidas: { increment: r.repetidas }, comProblema: { increment: r.comProblema },
        },
      });
      return r;
    }, { timeout: 30_000 });
  },

  async ultima(businessId: string, agora: Date = new Date()): Promise<UltimaImportacao | null> {
    // Importação que não cadastrou ninguém (subir de novo para conferir, retomada) não esconde a anterior.
    const imp = await prisma.clientImportacao.findFirst({
      where: { businessId, cadastradas: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, arquivo: true, createdAt: true, cadastradas: true, completadas: true, comProblema: true, desfeitaEm: true },
    });
    if (!imp) return null;
    return {
      id: imp.id, arquivo: imp.arquivo, criadaEm: imp.createdAt.toISOString(),
      cadastradas: imp.cadastradas, completadas: imp.completadas, comProblema: imp.comProblema,
      desfeitaEm: imp.desfeitaEm ? imp.desfeitaEm.toISOString() : null,
      podeDesfazer: !imp.desfeitaEm && imp.cadastradas > 0 && dentroDoPrazo(imp.createdAt, agora),
    };
  },

  /**
   * Remove as clientes criadas pela última importação que ainda não têm nenhum movimento
   * (agendamento, comanda, clube, mensagem, foto, ficha…). As outras ficam.
   */
  async desfazer(businessId: string, id: string, agora: Date = new Date()): Promise<{ removidas: number; ficaram: number }> {
    return prisma.$transaction(async (tx) => {
      // A mesma trava da gravação: um lote de outra aba não entra no meio do desfazer.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${businessId}))`;
      const ultima = await tx.clientImportacao.findFirst({
        where: { businessId, cadastradas: { gt: 0 } }, orderBy: { createdAt: 'desc' }, select: { id: true, createdAt: true, desfeitaEm: true },
      });
      if (!ultima || ultima.id !== id || ultima.desfeitaEm || !dentroDoPrazo(ultima.createdAt, agora)) {
        throw new ConflictError('Esta importação não pode mais ser desfeita.');
      }
      const criadas = await tx.client.count({ where: { businessId, importacaoId: id } });
      const { count } = await tx.client.deleteMany({
        where: {
          businessId, importacaoId: id,
          appointments: { none: {} }, comandas: { none: {} }, photos: { none: {} }, consents: { none: {} },
          waitlistEntries: { none: {} }, whatsappConversations: { none: {} }, whatsappEnvios: { none: {} },
          clubeContratos: { none: {} }, technicalSheet: { is: null },
        },
      });
      await tx.clientImportacao.update({ where: { id }, data: { desfeitaEm: agora } });
      return { removidas: count, ficaram: criadas - count };
    }, { timeout: 30_000 });
  },
};
