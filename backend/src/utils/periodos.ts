/** Período do dia em "HH:mm". O fim é exclusivo: quem termina às 10:00 não cruza quem começa às 10:00. */
export interface Periodo {
  start: string;
  end: string;
}

/** "09:30" ou "09:30:00" → 570. */
export const paraMinutos = (hora: string): number => {
  const [h = 0, m = 0] = hora.split(':').map(Number);
  return h * 60 + m;
};

/** 570 → "09:30". */
export const paraHora = (minutos: number): string =>
  `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;

/** Um atendimento que começa em `inicio` (minutos) e dura `duracao` invade algum dos períodos? */
export const cruzaAlgum = (inicio: number, duracao: number, periodos: Periodo[]): boolean =>
  periodos.some(({ start, end }) => inicio < paraMinutos(end) && inicio + duracao > paraMinutos(start));
