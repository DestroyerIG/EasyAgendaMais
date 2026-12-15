/** Indicação de embaixador: o ?ref do link, o cookie (gravado por /api/indicacao) e o código digitado. */

export interface Indicacao {
  apelido: string;
  /** Só o primeiro nome. */
  nome: string;
}

/** Apelido a partir do que a pessoa digitou ou colou (aceita o link inteiro). Vazio = nada aproveitável. */
export function limparCodigo(bruto: unknown): string {
  if (typeof bruto !== 'string') return '';
  const doLink = /[?&]ref=([^&#\s]+)/.exec(bruto);
  // Mesma normalização do backend (embaixadores.rules.ts).
  return (doLink ? doLink[1] : bruto)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Undefined = não deu para saber (rede, limite de consultas). Null = não há indicação. */
async function pedir(url: string, init?: RequestInit): Promise<Indicacao | null | undefined> {
  try {
    const r = await fetch(url, { cache: 'no-store', ...init });
    if (!r.ok) return undefined;
    return ((await r.json()) as { indicacao?: Indicacao | null }).indicacao ?? null;
  } catch {
    return undefined;
  }
}

const refDaUrl = (): string => limparCodigo(new URLSearchParams(window.location.search).get('ref'));

let captura: { apelido: string; resposta: Promise<Indicacao | null | undefined> } | null = null;

/** Grava a indicação do ?ref, se houver. O formulário espera esta resposta para não ler o cookie antes da hora. */
export function capturarRefDaUrl(): Promise<Indicacao | null | undefined> | null {
  const apelido = refDaUrl();
  if (apelido && captura?.apelido !== apelido) {
    captura = {
      apelido,
      resposta: pedir('/api/indicacao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apelido }),
      }),
    };
  }
  return captura?.resposta ?? null;
}

export async function indicacaoAtual(): Promise<Indicacao | null | undefined> {
  const capturada = await capturarRefDaUrl();
  return capturada ?? pedir('/api/indicacao');
}

export const conferirCodigo = (codigo: string) =>
  pedir(`/api/indicacao?codigo=${encodeURIComponent(limparCodigo(codigo))}`);
