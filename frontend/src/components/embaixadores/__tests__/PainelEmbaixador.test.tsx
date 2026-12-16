import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { PainelEmbaixador as Painel } from '@/types/embaixadores';
import { ARTES } from '@/lib/kitEmbaixador';
import { PainelEmbaixador } from '../PainelEmbaixador';

vi.setConfig({ testTimeout: 30000 });

const LINK = 'https://site.test/?ref=bia';
const progresso = {
  inicio: '2026-12-16T15:00:00.000Z',
  fim: '2027-03-16T15:00:00.000Z',
  pagantes: 1,
  meta: 3,
  encerrado: false,
  renovadaAte: null,
};
const base: Painel = {
  status: 'aprovado',
  apelido: 'bia',
  link: LINK,
  cadastros: 7,
  pagantes: 4,
  progresso,
  descontoPercentual: 25,
  pagantesParaRenovar: 3,
};
const abrir = (p: Partial<Painel> = {}) => render(<PainelEmbaixador painel={{ ...base, ...p }} />);
const cortesia = () => within(screen.getByRole('region', { name: 'Sua cortesia' }));
const copiar = (writeText: (t: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('link e código', () => {
  it('mostra os dois e copia o link', async () => {
    const escrever = vi.fn().mockResolvedValue(undefined);
    copiar(escrever);
    abrir();
    const bloco = within(screen.getByRole('region', { name: 'Seu link e seu código' }));
    expect(bloco.getByText(LINK)).toBeInTheDocument();
    expect(bloco.getByText('bia')).toBeInTheDocument();
    fireEvent.click(bloco.getByRole('button', { name: 'Copiar link' }));
    expect(await bloco.findByRole('button', { name: 'Copiado' })).toBeInTheDocument();
    expect(escrever).toHaveBeenCalledWith(LINK);
  });

  it('navegador que não deixa copiar: avisa e o link continua na tela', async () => {
    copiar(() => Promise.reject(new Error('negado')));
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Selecione o texto');
    expect(screen.getByText(LINK)).toBeInTheDocument();
  });

  it('envia pelo WhatsApp com a mensagem pronta e sem destinatário', () => {
    abrir();
    const url = new URL(screen.getByRole('link', { name: 'Enviar no WhatsApp' }).getAttribute('href') ?? '');
    expect(url.origin + url.pathname).toBe('https://wa.me/');
    expect(url.searchParams.get('text')).toContain(LINK);
    expect(url.searchParams.get('text')).toContain('25%');
  });
});

describe('cortesia', () => {
  it('com prazo: data, progresso e quanto falta', () => {
    abrir();
    expect(cortesia().getByText('Cortesia até 16/03/2027')).toBeInTheDocument();
    expect(cortesia().getByText('1 de 3 pagantes')).toBeInTheDocument();
    expect(cortesia().getByText('Faltam 2 para poder renovar.')).toBeInTheDocument();
    expect(cortesia().getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  });

  it('falta um: singular', () => {
    abrir({ progresso: { ...progresso, pagantes: 2 } });
    expect(cortesia().getByText('Falta 1 para poder renovar.')).toBeInTheDocument();
  });

  it('meta batida, com sobra: a barra para no fim e não promete a renovação', () => {
    abrir({ progresso: { ...progresso, pagantes: 5 } });
    expect(cortesia().getByText('5 de 3 pagantes')).toBeInTheDocument();
    expect(cortesia().getByText('Meta batida! A equipe do EasyAgenda+ vai analisar a renovação.')).toBeInTheDocument();
    expect(cortesia().getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
  });

  it('já renovada', () => {
    abrir({ progresso: { ...progresso, pagantes: 3, renovadaAte: '2027-06-16T15:00:00.000Z' } });
    expect(cortesia().getByText('Renovada até 16/06/2027')).toBeInTheDocument();
    expect(cortesia().queryByText(/meta batida|para poder renovar/i)).toBeNull();
  });

  it('período encerrado mostra o resultado, sem dizer quanto falta', () => {
    abrir({ progresso: { ...progresso, encerrado: true } });
    expect(cortesia().getByText('Período encerrado em 16/03/2027')).toBeInTheDocument();
    expect(cortesia().getByText('1 de 3 pagantes')).toBeInTheDocument();
    expect(cortesia().queryByText(/para poder renovar/)).toBeNull();
  });

  it('sem prazo não tem meta', () => {
    abrir({ progresso: { ...progresso, fim: null, meta: null } });
    expect(cortesia().getByText('Cortesia sem prazo')).toBeInTheDocument();
    expect(cortesia().queryByRole('progressbar')).toBeNull();
  });

  it('ainda sem cortesia', () => {
    abrir({ progresso: null });
    expect(cortesia().getByText('Sua cortesia ainda não foi ativada. Fale com o suporte.')).toBeInTheDocument();
  });
});

describe('resultados e regras', () => {
  it('totais desde o início', () => {
    abrir();
    const bloco = within(screen.getByRole('region', { name: 'Resultados desde o início' }));
    expect(bloco.getByText('7')).toBeInTheDocument();
    expect(bloco.getByText('4')).toBeInTheDocument();
  });

  it('as regras usam o desconto que veio da API', () => {
    abrir();
    expect(within(screen.getByRole('region', { name: 'Como conta' })).getByText(/25% de desconto/)).toBeInTheDocument();
  });
});

describe('material de divulgação', () => {
  it('é inspiração, não obrigação: incentiva fotos próprias', () => {
    abrir();
    const kit = within(screen.getByRole('region', { name: 'Material de divulgação' }));
    expect(kit.getByText(/são inspirações, o uso não é obrigatório/i)).toBeInTheDocument();
    expect(kit.getByText(/use suas próprias fotos/i)).toBeInTheDocument();
    expect(kit.getByText(/autorização de quem aparece/i)).toBeInTheDocument();
  });

  it('três textos com copiar e todas as artes para baixar', async () => {
    const escrever = vi.fn().mockResolvedValue(undefined);
    copiar(escrever);
    abrir();
    const kit = within(screen.getByRole('region', { name: 'Material de divulgação' }));
    const botoes = kit.getAllByRole('button', { name: /^Copiar: / });
    expect(botoes).toHaveLength(3);
    fireEvent.click(botoes[1]);
    expect(await kit.findByText('Copiado')).toBeInTheDocument();
    expect(escrever.mock.calls[0][0]).toContain('código bia');
    for (const arte of ARTES) {
      const baixar = kit.getByRole('link', { name: `Baixar: ${arte.titulo} (${arte.formato})` });
      expect(baixar).toHaveAttribute('href', arte.arquivo);
      expect(baixar).toHaveAttribute('download');
    }
  });
});

describe('participação pausada', () => {
  it('mostra os números e o aviso, sem link, código nem material', () => {
    abrir({ status: 'pausado', apelido: null, link: null });
    expect(screen.getByText(/sua participação está pausada: o link não conta novas indicações/i)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Resultados desde o início' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Seu link e seu código' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Material de divulgação' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Como conta' })).toBeNull();
  });
});
