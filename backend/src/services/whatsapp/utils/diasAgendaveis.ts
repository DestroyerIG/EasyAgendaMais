/**
 * Dias que o robô oferece para agendar, contados no fuso do estabelecimento.
 *
 * O robô atende 24h: quem escreve depois do fechamento não vê "hoje" na lista,
 * porque não sobra horário. Os horários de cada dia continuam limitados ao
 * expediente por generateAvailableTimeSlots.
 */

const FUSO_PADRAO = 'America/Sao_Paulo';

interface ConfigDoDia {
  closingTime?: string;
  timezone?: string;
}

const fusoValido = (fuso?: string): string => {
  if (!fuso) return FUSO_PADRAO;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: fuso });
    return fuso;
  } catch {
    return FUSO_PADRAO;
  }
};

/** Data "YYYY-MM-DD" e minutos do dia no fuso informado. */
export const agoraNoFuso = (agora: Date, fuso?: string): { data: string; minutos: number } => {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: fusoValido(fuso),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(agora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '00';
  return {
    data: `${valor('year')}-${valor('month')}-${valor('day')}`,
    minutos: Number(valor('hour')) * 60 + Number(valor('minute')),
  };
};

const paraMinutos = (hhmm?: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const somarDias = (data: string, dias: number): string => {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a ?? 1970, (m ?? 1) - 1, (d ?? 1) + dias)).toISOString().slice(0, 10);
};

export const proximosDiasAgendaveis = (
  config: ConfigDoDia = {},
  quantidade = 7,
  agora: Date = new Date(),
): string[] => {
  const { data: hoje, minutos } = agoraNoFuso(agora, config.timezone);
  const fechamento = paraMinutos(config.closingTime);
  const inicio = fechamento !== null && minutos >= fechamento ? 1 : 0;
  return Array.from({ length: quantidade }, (_, i) => somarDias(hoje, inicio + i));
};
