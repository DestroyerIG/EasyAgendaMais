import { describe, expect, it } from 'vitest';
import { agoraNoFuso, proximosDiasAgendaveis } from '../services/whatsapp/utils/diasAgendaveis.js';

const SP = { closingTime: '18:00', timezone: 'America/Sao_Paulo' };

describe('proximosDiasAgendaveis', () => {
  it('antes de abrir, a lista comeca hoje', () => {
    expect(proximosDiasAgendaveis(SP, 3, new Date('2026-04-18T06:00:00-03:00')))
      .toEqual(['2026-04-18', '2026-04-19', '2026-04-20']);
  });

  it('durante o expediente, a lista comeca hoje', () => {
    expect(proximosDiasAgendaveis(SP, 1, new Date('2026-04-18T17:59:00-03:00'))).toEqual(['2026-04-18']);
  });

  it('a partir do fechamento, a lista comeca amanha e mantem a quantidade', () => {
    const dias = proximosDiasAgendaveis(SP, 7, new Date('2026-04-18T18:00:00-03:00'));
    expect(dias[0]).toBe('2026-04-19');
    expect(dias).toHaveLength(7);
  });

  it('usa o fuso do estabelecimento, nao o do servidor (23h em SP ja e outro dia em UTC)', () => {
    expect(proximosDiasAgendaveis(SP, 1, new Date('2026-04-18T23:30:00-03:00'))).toEqual(['2026-04-19']);
  });

  it('de madrugada a lista comeca no proprio dia', () => {
    expect(proximosDiasAgendaveis(SP, 1, new Date('2026-04-19T01:00:00-03:00'))).toEqual(['2026-04-19']);
  });

  it('vira o mes e o ano', () => {
    expect(proximosDiasAgendaveis(SP, 3, new Date('2026-12-31T20:00:00-03:00')))
      .toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('sem horario de fechamento ou fuso, nao pula hoje e usa Sao Paulo', () => {
    expect(proximosDiasAgendaveis({}, 1, new Date('2026-04-18T23:30:00-03:00'))).toEqual(['2026-04-18']);
    expect(proximosDiasAgendaveis({ timezone: 'Fuso/Invalido' }, 1, new Date('2026-04-18T23:30:00-03:00'))).toEqual(['2026-04-18']);
  });
});

describe('agoraNoFuso', () => {
  it('devolve data e minutos no fuso', () => {
    expect(agoraNoFuso(new Date('2026-04-18T00:15:00Z'), 'America/Sao_Paulo')).toEqual({ data: '2026-04-17', minutos: 21 * 60 + 15 });
  });

  it('meia-noite vira 0 minutos', () => {
    expect(agoraNoFuso(new Date('2026-04-18T03:00:00Z'), 'America/Sao_Paulo')).toEqual({ data: '2026-04-18', minutos: 0 });
  });
});
