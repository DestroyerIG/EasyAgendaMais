import { z } from 'zod';
import { normalizePhone } from '../../utils/whatsapp.js';
import {
  MOTIVOS_QUE_BARRAM, type ClienteExistente, type DadosLinha, type LinhaImport, type Motivo,
} from './importacao.types.js';

const LIMITE_NOME = 255;
const LIMITE_ENDERECO = 500;
/** O mesmo limite do formulário de cliente. */
export const LIMITE_OBSERVACOES = 1000;

const emailValido = z.string().email();
const vazio = (s: string | null | undefined): boolean => !s || !s.trim();
const doisDigitos = (n: number) => String(n).padStart(2, '0');

const montarData = (ano: number, mes: number, dia: number, hoje: Date): string | null => {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  if (ano < 1900 || d.getTime() > hoje.getTime()) return null;
  return `${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}`;
};

/** Lê o aniversário da planilha: dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa ou aaaa-mm-dd. */
export function lerAniversario(
  texto: string | undefined, hoje: Date,
): { ymd: string | null; motivo: 'aniversario_invalido' | 'aniversario_sem_ano' | null } {
  const t = (texto ?? '').trim();
  if (!t) return { ymd: null, motivo: null };
  const invalido = { ymd: null, motivo: 'aniversario_invalido' as const };

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (iso) {
    const ymd = montarData(Number(iso[1]), Number(iso[2]), Number(iso[3]), hoje);
    return ymd ? { ymd, motivo: null } : invalido;
  }
  if (/^\d{1,2}[/.-]\d{1,2}$/.test(t)) return { ymd: null, motivo: 'aniversario_sem_ano' };
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (!br) return invalido;
  let ano = Number(br[3]);
  if (br[3].length === 2) {
    const atual = hoje.getUTCFullYear() % 100;
    ano += ano <= atual ? 2000 : 1900;
  }
  const ymd = montarData(ano, Number(br[2]), Number(br[1]), hoje);
  return ymd ? { ymd, motivo: null } : invalido;
}

const opcional = (s: string | undefined, max: number): string | null => {
  const t = (s ?? '').trim();
  return t ? t.slice(0, max) : null;
};

export function prepararLinha(l: LinhaImport, hoje: Date): { dados: DadosLinha; motivos: Motivo[] } {
  const motivos: Motivo[] = [];
  const nome = l.nome.trim().replace(/\s+/g, ' ').slice(0, LIMITE_NOME);
  if (nome.length < 2) motivos.push('sem_nome');

  let telefone = '';
  if (vazio(l.telefone)) motivos.push('sem_telefone');
  else {
    telefone = normalizePhone(l.telefone) ?? '';
    if (!telefone) motivos.push('telefone_invalido');
  }

  let email = opcional(l.email, 255);
  if (email && !emailValido.safeParse(email).success) {
    motivos.push('email_invalido');
    email = null;
  }

  const aniv = lerAniversario(l.aniversario, hoje);
  if (aniv.motivo) motivos.push(aniv.motivo);

  return {
    dados: {
      nome, telefone, email, aniversario: aniv.ymd,
      endereco: opcional(l.endereco, LIMITE_ENDERECO),
      observacoes: opcional(l.observacoes, LIMITE_OBSERVACOES),
    },
    motivos,
  };
}

export function barrada(motivos: Motivo[], aceitarSemCampo: boolean): boolean {
  if (motivos.some((m) => MOTIVOS_QUE_BARRAM.includes(m))) return true;
  return motivos.length > 0 && !aceitarSemCampo;
}

/** Só os campos vazios da cliente que já existe; observações são acrescentadas ao fim. */
export function camposACompletar(
  existente: ClienteExistente, dados: DadosLinha,
): { email?: string; birthDate?: string; address?: string; notes?: string } | null {
  const r: { email?: string; birthDate?: string; address?: string; notes?: string } = {};
  if (vazio(existente.email) && dados.email) r.email = dados.email;
  if (vazio(existente.birthDate) && dados.aniversario) r.birthDate = dados.aniversario;
  if (vazio(existente.address) && dados.endereco) r.address = dados.endereco;
  if (dados.observacoes) {
    const atual = existente.notes?.trim() ?? '';
    if (!atual) r.notes = dados.observacoes.slice(0, LIMITE_OBSERVACOES);
    else if (!atual.includes(dados.observacoes) && atual.length + 1 < LIMITE_OBSERVACOES) {
      r.notes = `${atual}\n${dados.observacoes}`.slice(0, LIMITE_OBSERVACOES);
    }
  }
  return Object.keys(r).length ? r : null;
}
