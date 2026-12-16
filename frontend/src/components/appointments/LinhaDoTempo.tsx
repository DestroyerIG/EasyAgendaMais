'use client';

/**
 * Linha do tempo da Agenda no computador (agenda-desktop.html).
 *
 * Dado real: colunas de profissional, horário, cliente, serviço, valor, status e a
 * duração de cada agendamento (service_duration_minutes) vêm de GET /appointments; a
 * faixa de horas começa no horário de funcionamento configurado (GET /business/settings)
 * e as vagas livres saem do cruzamento dos dois. Os blocos são do conjunto que o filtro
 * deixou passar; as colunas, a régua e os buracos são do dia — o filtro de status não
 * desocupa horário. É a duração real de cada atendimento que define a altura do bloco
 * dele — usar uma duração fixa para todos sobrepunha o bloco de um serviço mais curto no
 * do atendimento marcado logo em seguida (achado do usuário).
 * duracaoPadraoMinutos é só fallback técnico para um agendamento sem duração própria (o
 * DTO sempre traz service_duration_minutes). Clicar no bloco abre o painel de detalhes
 * (agendamento-detalhes.html); os botões rápidos do bloco são as ações do status dele
 * (ACOES_POR_STATUS), menos cancelar e voltar para confirmado, que ficam no painel.
 * O almoço de cada profissional (breakStart/breakEnd de GET /business/professionals) é
 * desenhado na coluna dela e conta como horário ocupado nas vagas livres.
 * Fora da tela: "encaixe inteligente"/"encaixe rápido" e faixa de "ação química" do
 * arquivo de referência, que dependem de dados e funções que não existem.
 *
 * A régua se abre conforme o dia é marcado (calcularRegua): hora vazia fica recolhida em
 * ALTURA_HORA_VAZIA; hora com atendimento, em qualquer coluna, abre em ALTURA_HORA; e só a
 * hora de um serviço muito curto abre mais, o suficiente para uma linha de texto. A posição
 * de tudo sai da mesma régua, sempre crescente no tempo: horários que não se cruzam nunca
 * se sobrepõem na tela. Os que se cruzam (marcações antigas, ou um cancelado e quem entrou
 * no lugar) dividem a coluna lado a lado (organizarLadoALado).
 */

import { useEffect, useState, type MouseEvent } from 'react';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/formatters';
import { Avatar, Icon, StatusChip, STATUS_STRIPE_CLASS } from '@/components/ui';
import type { Appointment } from '@/types';
import { ACOES_POR_STATUS, ROTULO_ACAO, type AcaoAgendamento } from './acoes';
import { useVocabulario } from '@/hooks/useVocabulario';

/** O que um clique num horário livre já sabe do novo agendamento. */
export interface InicialNovoAgendamento {
  professionalId?: string;
  date?: string;
  time?: string;
}

/** Almoço de cada profissional, por id, em "HH:MM". */
export type IntervalosPorProfissional = Record<string, { inicio: string; fim: string } | undefined>;

/** Horário ocupado que não é atendimento (almoço), em minutos desde a meia-noite. */
export interface Bloqueio {
  inicio: number;
  fim: number;
}

/** "12:00"–"13:00" → { inicio: 720, fim: 780 }; sem intervalo ou com fim antes do início, nada. */
export const bloqueioDoIntervalo = (intervalo?: { inicio: string; fim: string }): Bloqueio | null => {
  if (!intervalo) return null;
  const inicio = paraMinutos(intervalo.inicio);
  const fim = paraMinutos(intervalo.fim);
  return fim > inicio ? { inicio, fim } : null;
};

/** Altura de uma hora com atendimento — o valor do arquivo de referência. */
export const ALTURA_HORA = 80;

/** Altura de uma hora sem nenhum atendimento: cabe o rótulo da régua e uma linha de texto. */
export const ALTURA_HORA_VAZIA = 28;

/** Altura mínima do bloco de um atendimento: uma linha de texto e os botões rápidos. */
export const ALTURA_MINIMA_BLOCO_PX = 28;

/** A partir desta altura o serviço desce para baixo do nome da cliente. */
const ALTURA_DUAS_LINHAS_PX = 38;

/**
 * Abrir e fechar uma hora move tudo junto. Anima sempre, por decisão de produto: o "!" vence a
 * regra geral de globals.css que zera as transições com prefers-reduced-motion.
 */
const ANIMACAO_REGUA = 'transition-[top,height] !duration-300 ease-out';

/** Faixa mínima desenhada, também do arquivo de referência: 08:00 às 20:00. */
export const HORA_INICIO_PADRAO = 8;
export const HORA_FIM_PADRAO = 20;

/** Buraco menor que isso não vira bloco de "livre" — não dá para encaixar nada. */
export const VAGA_MINIMA_MINUTOS = 30;

/** Ícone do canto do bloco por status (agenda-desktop.html). */
const ICONE_STATUS: Record<string, string> = {
  confirmado: 'verified',
  em_atendimento: 'content_cut',
  concluido: 'check_circle',
  faltou: 'person_off',
  aguardando_pagamento: 'hourglass_top',
};

/** Ações que o bloco oferece no hover; cancelar e voltar para confirmado ficam no painel. */
const acoesDoBloco = (status: Appointment['status']): AcaoAgendamento[] =>
  (ACOES_POR_STATUS[status] ?? []).filter((acao) => acao !== 'cancelar' && acao !== 'desfazer_inicio');

/**
 * Um tom por profissional, na ordem da referência: laranja da marca, azul `tertiary`
 * e verde de sucesso, repetindo o ciclo quando houver mais de três.
 */
const TONS_PROFISSIONAL = [
  { fundo: 'bg-brand-text/15', texto: 'text-brand-text', anel: 'ring-brand/20' },
  { fundo: 'bg-tertiary/15', texto: 'text-tertiary', anel: 'ring-tertiary-container/30' },
  { fundo: 'bg-success/15', texto: 'text-success-text', anel: 'ring-success/20' },
] as const;

export const tomDoProfissional = (indice: number) => TONS_PROFISSIONAL[indice % TONS_PROFISSIONAL.length];

/** "09:30:00" → 570. Sem passar por Date, como o resto do painel já faz. */
export const paraMinutos = (hora: string): number => {
  const [h, m] = (hora || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** 570 → "09:30". */
export const paraHoraTexto = (minutos: number): string => {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

/**
 * Duração real do atendimento (service_duration_minutes, do GET /appointments) e só na
 * falta dela — agendamento antigo antes deste campo existir — a duração de exemplo.
 * Sem isso todo bloco desenhava com a mesma duração fixa e um serviço mais curto que ela
 * (ex.: 30 min) se sobrepunha ao próximo atendimento marcado logo depois (achado do
 * usuário: cards se sobrepondo com horários próximos).
 */
export const duracaoReal = (agendamento: Appointment, duracaoPadraoMinutos: number): number =>
  agendamento.service_duration_minutes || duracaoPadraoMinutos;

/** 60 → "60 min": a duração embaixo da hora no cartão do celular (agenda-mobile.html). */
export const formatarMinutos = (minutos: number): string => `${minutos} min`;

/**
 * "8h - 19h": o horário de funcionamento do negócio, do jeito que agenda-mobile.html
 * escreve. Com os minutos quando a abertura ou o fechamento não cai na hora cheia.
 */
export const formatarHorarioFuncionamento = (aberturaMinutos: number, fechamentoMinutos: number): string => {
  const hora = (minutos: number) => {
    const h = Math.floor(minutos / 60);
    const m = minutos % 60;
    return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
  };
  return `${hora(aberturaMinutos)} - ${hora(fechamentoMinutos)}`;
};

/** 30 → "30m"; 60 → "1h"; 90 → "1h30" (formato do bloco de horário livre). */
export const formatarDuracao = (minutos: number): string => {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h${String(m).padStart(2, '0')}`;
};

/** "08:30 – 10:00", com o travessão do arquivo de referência. Passou da meia-noite, volta para 00h. */
export const faixaHorariaTexto = (inicioMinutos: number, duracaoMinutos: number): string =>
  `${paraHoraTexto(inicioMinutos)} – ${paraHoraTexto((inicioMinutos + duracaoMinutos) % (24 * 60))}`;

export interface FaixaHoras {
  horaInicio: number;
  horaFim: number;
  inicioMinutos: number;
  fimMinutos: number;
  horas: number[];
}

/** Horário de funcionamento do negócio, em minutos desde a meia-noite. */
export interface HorarioFuncionamento {
  aberturaMinutos: number;
  fechamentoMinutos: number;
}

/**
 * Faixa de horas desenhada: começa no horário de funcionamento configurado do negócio
 * (GET /business/settings) e se estica quando existe agendamento fora dele. Sem o
 * horário configurado, cai na janela 08:00–20:00 do arquivo de referência, que é o
 * padrão de desenho — nunca uma afirmação sobre o negócio.
 */
export function calcularFaixaHoras(
  agendamentos: Appointment[],
  duracaoPadraoMinutos: number,
  horarioFuncionamento?: HorarioFuncionamento | null,
): FaixaHoras {
  let horaInicio = horarioFuncionamento
    ? Math.floor(horarioFuncionamento.aberturaMinutos / 60)
    : HORA_INICIO_PADRAO;
  let horaFim = horarioFuncionamento
    ? Math.ceil(horarioFuncionamento.fechamentoMinutos / 60)
    : HORA_FIM_PADRAO;

  agendamentos.forEach((agendamento) => {
    const inicio = paraMinutos(agendamento.time);
    horaInicio = Math.min(horaInicio, Math.floor(inicio / 60));
    horaFim = Math.max(horaFim, Math.ceil((inicio + duracaoReal(agendamento, duracaoPadraoMinutos)) / 60));
  });

  // O dia acaba às 24:00: um atendimento às 23:30 não pode esticar a régua até "25:00".
  horaInicio = Math.max(0, horaInicio);
  horaFim = Math.min(24, Math.max(horaFim, horaInicio + 1));

  const horas: number[] = [];
  for (let hora = horaInicio; hora <= horaFim; hora += 1) horas.push(hora);

  return { horaInicio, horaFim, inicioMinutos: horaInicio * 60, fimMinutos: horaFim * 60, horas };
}

export interface HoraDaRegua {
  hora: number;
  topo: number;
  altura: number;
  aberta: boolean;
}

/** Régua do dia: cada hora com a sua altura, e a conversão entre minuto e pixel. */
export interface Regua {
  horas: HoraDaRegua[];
  alturaTotal: number;
  /** Minuto do dia → pixels a partir do topo da grade. */
  paraPixel: (minutos: number) => number;
  /** Pixels a partir do topo da grade → minuto do dia. */
  paraMinuto: (pixels: number) => number;
}

/**
 * Altura de cada hora do dia. Cancelado também abre a hora, porque o bloco dele é desenhado.
 * `agoraMinutos` (só no dia de hoje) mantém a hora atual aberta para a linha "Agora".
 */
export function calcularRegua(
  agendamentos: Appointment[],
  faixa: FaixaHoras,
  duracaoPadraoMinutos: number,
  agoraMinutos?: number | null,
): Regua {
  let alturaTotal = 0;
  const horas = faixa.horas.slice(0, -1).map((hora): HoraDaRegua => {
    const inicioHora = hora * 60;
    const fimHora = inicioHora + 60;
    const duracoes = agendamentos
      .map((a) => ({ inicio: paraMinutos(a.time), duracao: duracaoReal(a, duracaoPadraoMinutos) }))
      .filter(({ inicio, duracao }) => inicio < fimHora && inicio + duracao > inicioHora)
      .map(({ duracao }) => duracao);
    const ehAgora = agoraMinutos != null && agoraMinutos >= inicioHora && agoraMinutos < fimHora;
    const aberta = duracoes.length > 0 || ehAgora;
    const altura = aberta
      ? Math.max(ALTURA_HORA, ...duracoes.map((d) => Math.ceil((ALTURA_MINIMA_BLOCO_PX * 60) / d)))
      : ALTURA_HORA_VAZIA;
    const topo = alturaTotal;
    alturaTotal += altura;
    return { hora, topo, altura, aberta };
  });

  return {
    horas,
    alturaTotal,
    paraPixel: (minutos) => {
      if (minutos <= faixa.inicioMinutos) return 0;
      const h = horas[Math.floor((minutos - faixa.inicioMinutos) / 60)];
      return h ? h.topo + ((minutos - h.hora * 60) / 60) * h.altura : alturaTotal;
    },
    paraMinuto: (pixels) => {
      const h = horas.find(({ topo, altura }) => pixels < topo + altura);
      return h ? h.hora * 60 + (Math.max(pixels - h.topo, 0) / h.altura) * 60 : faixa.fimMinutos;
    },
  };
}

/** Posição do bloco na grade, em pixels, a partir do horário, da duração e da régua do dia. */
export function posicaoDoBloco(
  inicioMinutos: number,
  duracaoMinutos: number,
  regua: Regua,
): { top: number; altura: number } {
  const top = regua.paraPixel(inicioMinutos);
  return { top, altura: regua.paraPixel(inicioMinutos + duracaoMinutos) - top };
}

/** Em qual faixa vertical da coluna o bloco fica, e em quantas ela foi dividida. */
export interface LugarNaColuna {
  indice: number;
  total: number;
}

/**
 * Atendimentos que se cruzam dividem a coluna em vez de um cobrir o outro. Cancelado fica
 * sempre à direita e nunca ocupa a coluna inteira: o horário dele está livre para agendar.
 */
export function organizarLadoALado(
  agendamentos: Appointment[],
  duracaoPadraoMinutos: number,
): Map<string, LugarNaColuna> {
  const blocos = agendamentos
    .map((a) => {
      const inicio = paraMinutos(a.time);
      return { id: a.id, inicio, fim: inicio + duracaoReal(a, duracaoPadraoMinutos), cancelado: a.status === 'cancelado' };
    })
    .sort((a, b) => a.inicio - b.inicio);

  // Grupos de blocos ligados por cruzamento: só eles dividem o espaço entre si.
  const grupos: Array<{ fim: number; blocos: typeof blocos }> = [];
  blocos.forEach((bloco) => {
    const grupo = grupos[grupos.length - 1];
    if (grupo && bloco.inicio < grupo.fim) {
      grupo.blocos.push(bloco);
      grupo.fim = Math.max(grupo.fim, bloco.fim);
    } else {
      grupos.push({ fim: bloco.fim, blocos: [bloco] });
    }
  });

  const lugares = new Map<string, LugarNaColuna>();
  grupos.forEach((grupo) => {
    /** Põe cada bloco na primeira faixa livre, a partir de `primeira`; devolve quantas faixas há. */
    const distribuir = (lista: typeof blocos, primeira: number): number => {
      const fins: number[] = [];
      lista.forEach((bloco) => {
        const livre = fins.findIndex((fim) => fim <= bloco.inicio);
        const faixa = livre >= 0 ? livre : fins.length;
        fins[faixa] = bloco.fim;
        lugares.set(bloco.id, { indice: primeira + faixa, total: 1 });
      });
      return primeira + fins.length;
    };
    const ativos = distribuir(grupo.blocos.filter((b) => !b.cancelado), 0);
    const cancelados = grupo.blocos.filter((b) => b.cancelado);
    const total = cancelados.length > 0 ? distribuir(cancelados, Math.max(ativos, 1)) : ativos;
    grupo.blocos.forEach((b) => { lugares.get(b.id)!.total = total; });
  });
  return lugares;
}

export interface VagaLivre {
  inicioMinutos: number;
  duracaoMinutos: number;
}

/**
 * Buracos de pelo menos 30 minutos entre os atendimentos de um profissional, dentro
 * da faixa desenhada. Cancelado não ocupa horário, então o intervalo dele conta como livre;
 * os `bloqueios` (almoço) ocupam como um atendimento.
 *
 * `apenasEntreAtendimentos` deixa de fora o buraco antes do primeiro e depois do último
 * atendimento: é o que a lista do celular mostra (agenda-mobile.html tem uma linha de
 * horário livre no meio da lista, nenhuma nas pontas). As pontas são as dos atendimentos,
 * não as do almoço: um almoço antes do primeiro atendimento não abre vaga na ponta.
 */
export function calcularVagasLivres(
  agendamentos: Appointment[],
  faixa: FaixaHoras,
  duracaoPadraoMinutos: number,
  opcoes?: { apenasEntreAtendimentos?: boolean },
  bloqueios: Bloqueio[] = [],
): VagaLivre[] {
  const apenasEntre = opcoes?.apenasEntreAtendimentos ?? false;
  const atendimentos = agendamentos
    .filter((agendamento) => agendamento.status !== 'cancelado')
    .map((agendamento) => {
      const inicio = paraMinutos(agendamento.time);
      return { inicio, fim: inicio + duracaoReal(agendamento, duracaoPadraoMinutos) };
    });
  const primeiroInicio = Math.min(...atendimentos.map((a) => a.inicio));
  const ultimoFim = Math.max(...atendimentos.map((a) => a.fim));
  const ocupados = [...atendimentos, ...bloqueios].sort((a, b) => a.inicio - b.inicio);

  const vagas: VagaLivre[] = [];
  let cursor = faixa.inicioMinutos;

  ocupados.forEach(({ inicio, fim }) => {
    // Na lista do celular só vale buraco que tem atendimento dos dois lados.
    const naPonta = apenasEntre && (cursor < primeiroInicio || inicio > ultimoFim);
    if (!naPonta && inicio - cursor >= VAGA_MINIMA_MINUTOS) {
      vagas.push({ inicioMinutos: cursor, duracaoMinutos: inicio - cursor });
    }
    cursor = Math.max(cursor, fim);
  });

  if (!apenasEntre && faixa.fimMinutos - cursor >= VAGA_MINIMA_MINUTOS) {
    vagas.push({ inicioMinutos: cursor, duracaoMinutos: faixa.fimMinutos - cursor });
  }

  return vagas;
}

export interface ColunaProfissional {
  id: string;
  nome: string;
  agendamentos: Appointment[];
}

/** Chave da coluna/chip de um agendamento — a mesma na grade e na peneira dos chips. */
export const chaveProfissional = (agendamento: Appointment): string =>
  agendamento.professional_id || agendamento.professional_name || 'sem-profissional';

/** Uma coluna por profissional que tem agendamento no período, em ordem alfabética. */
export function agruparPorProfissional(agendamentos: Appointment[], semProfissional = 'Sem profissional'): ColunaProfissional[] {
  const colunas = new Map<string, ColunaProfissional>();

  agendamentos.forEach((agendamento) => {
    const nome = agendamento.professional_name || semProfissional;
    const id = chaveProfissional(agendamento);
    const coluna = colunas.get(id) || { id, nome, agendamentos: [] };
    coluna.agendamentos.push(agendamento);
    colunas.set(id, coluna);
  });

  return Array.from(colunas.values())
    .map((coluna) => ({
      ...coluna,
      agendamentos: [...coluna.agendamentos].sort((a, b) => a.time.localeCompare(b.time)),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** "GMT-3" do relógio do aparelho — o rótulo da coluna de horas no arquivo de referência. */
export const fusoTexto = (minutosDeOffset: number): string => {
  const horas = -minutosDeOffset / 60;
  const sinal = horas < 0 ? '-' : '+';
  const inteiro = Math.floor(Math.abs(horas));
  const resto = Math.round((Math.abs(horas) - inteiro) * 60);
  return `GMT${sinal}${inteiro}${resto ? `:${String(resto).padStart(2, '0')}` : ''}`;
};

interface BlocoAgendamentoProps {
  agendamento: Appointment;
  duracaoMinutos: number;
  regua: Regua;
  lugar: LugarNaColuna;
  /** Quantas colunas a grade tem: com o lugar, diz quanta largura sobra para o texto. */
  totalColunas: number;
  actionLoading: string | null;
  onAcao: (agendamento: Appointment, acao: AcaoAgendamento) => void;
  /** Abre o painel de detalhes (agendamento-detalhes.html). Sem ela o bloco só informa. */
  onAbrirDetalhes?: (agendamento: Appointment) => void;
}

function BlocoAgendamento({
  agendamento,
  duracaoMinutos,
  regua,
  lugar,
  totalColunas,
  actionLoading,
  onAcao,
  onAbrirDetalhes,
}: BlocoAgendamentoProps) {
  const inicioMinutos = paraMinutos(agendamento.time);
  const { top, altura } = posicaoDoBloco(inicioMinutos, duracaoMinutos, regua);
  const cancelado = agendamento.status === 'cancelado';
  const acoes = acoesDoBloco(agendamento.status);
  const carregando = actionLoading === agendamento.id;
  const cliente = agendamento.client_name || 'Cliente';
  const horario = faixaHorariaTexto(inicioMinutos, duracaoMinutos);
  const duasLinhas = altura >= ALTURA_DUAS_LINHAS_PX;
  // Sem largura, sai primeiro o texto do status (ficam a faixa de cor e o ícone), depois o
  // preço e o fim do horário. O que sai da vista continua para leitor de tela.
  const divisoes = totalColunas * lugar.total;
  const mostrarStatus = divisoes <= 2;
  const mostrarPreco = divisoes <= 5;

  return (
    <div
      className={cn(
        'group absolute flex overflow-hidden rounded-control border',
        'transition-[top,height,box-shadow] !duration-300 ease-out',
        cancelado ? 'border-line/50 bg-surface-2/40 opacity-60' : 'border-line bg-surface hover:shadow-md',
      )}
      style={{
        top,
        height: altura,
        left: `calc(${(lugar.indice / lugar.total) * 100}% + 4px)`,
        width: `calc(${100 / lugar.total}% - 8px)`,
      }}
    >
      <div className={cn('w-1 shrink-0', STATUS_STRIPE_CLASS[agendamento.status])} />
      <div className={cn('relative flex w-full min-w-0 gap-2.5 px-2.5', altura >= ALTURA_HORA ? 'items-start py-2' : 'items-center')}>
        {/* Alvo de clique do bloco inteiro: cobre o texto (que não é interativo) e fica
            por baixo das ações rápidas, que são absolutas com z-10. Sem ele o bloco
            precisaria virar um botão com botões dentro. */}
        {onAbrirDetalhes && (
          <button
            type="button"
            aria-label={`Ver detalhes do agendamento de ${cliente}`}
            title={[horario, cliente, agendamento.service_name].filter(Boolean).join(' · ')}
            onClick={() => onAbrirDetalhes(agendamento)}
            className="absolute inset-0 cursor-pointer rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          />
        )}
        <span
          className={cn(
            'pointer-events-none shrink-0 text-[11px] font-semibold leading-5 tabular-nums text-muted',
            cancelado && 'line-through',
          )}
        >
          {mostrarPreco ? horario : paraHoraTexto(inicioMinutos)}
        </span>
        <div className={cn('pointer-events-none min-w-0 flex-1', !duasLinhas && 'flex items-baseline gap-1.5')}>
          <h4
            className={cn(
              'truncate text-[14px] font-semibold leading-5',
              cancelado ? 'text-muted line-through' : 'text-ink',
            )}
          >
            {cliente}
          </h4>
          <p
            className={cn(
              'truncate leading-4 text-muted',
              !duasLinhas && 'min-w-0 flex-1',
              cancelado ? 'text-[11px] font-semibold line-through' : 'text-[12px]',
            )}
          >
            {agendamento.service_name}
          </p>
        </div>
        <span
          className={cn(
            'pointer-events-none shrink-0 leading-5 tabular-nums',
            cancelado ? 'text-[11px] font-semibold text-muted line-through' : 'text-[13px] font-bold text-ink',
            !mostrarPreco && 'sr-only',
          )}
        >
          {formatCurrency(Number(agendamento.service_price || 0), { cents: false })}
        </span>
        {cancelado ? (
          <span className={cn('pointer-events-none shrink-0 text-[11px] font-semibold leading-5 text-muted', !mostrarPreco && 'sr-only')}>
            Cancelado
          </span>
        ) : (
          <>
            <StatusChip
              status={agendamento.status}
              className={mostrarStatus ? 'pointer-events-none shrink-0 px-2 text-[11px]' : 'sr-only'}
            />
            {!mostrarStatus && (
              <Icon
                name={ICONE_STATUS[agendamento.status]}
                size={16}
                className={cn('pointer-events-none shrink-0', agendamento.status === 'concluido' ? 'text-success' : 'text-status-confirmed')}
              />
            )}
          </>
        )}

        {/* Ações do status (ACOES_POR_STATUS, menos cancelar e voltar, que ficam no
            painel): aparecem no ponteiro e ao receber foco pelo teclado, e ficam sem alvo
            de clique enquanto invisíveis. */}
        {acoes.length > 0 && (
          <div
            className={cn(
              'pointer-events-none absolute right-0 z-10 flex gap-1 bg-surface px-1.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100',
              altura >= ALTURA_HORA ? 'top-1.5' : 'inset-y-0 items-center',
            )}
          >
            {acoes.map((acao) => (
              <button
                key={acao}
                type="button"
                aria-label={`${ROTULO_ACAO[acao].texto} de ${cliente}`}
                title={ROTULO_ACAO[acao].texto}
                disabled={carregando}
                onClick={() => onAcao(agendamento, acao)}
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded border border-line bg-surface transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50',
                  acao === 'iniciar' && 'text-brand-text hover:bg-brand/12',
                  acao === 'concluir' && 'text-success hover:bg-success/12',
                  acao === 'faltou' && 'text-danger hover:bg-danger/12',
                )}
              >
                <Icon name={ROTULO_ACAO[acao].icone} size={16} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface BlocoVagaLivreProps {
  vaga: VagaLivre;
  regua: Regua;
  /** Há um cancelado desenhado à direita, em cima desta vaga: o rótulo fica na esquerda. */
  comCancelado: boolean;
  /** Profissional da coluna e data do dia, que vão preenchidas no formulário. */
  professionalId?: string;
  data?: string;
  onNovoAgendamento: (inicial?: InicialNovoAgendamento) => void;
}

function BlocoVagaLivre({ vaga, regua, comCancelado, professionalId, data, onNovoAgendamento }: BlocoVagaLivreProps) {
  const { top, altura } = posicaoDoBloco(vaga.inicioMinutos, vaga.duracaoMinutos, regua);
  const duracao = formatarDuracao(vaga.duracaoMinutos);

  // O clique abre o formulário com a profissional da coluna, a data do dia e a hora da altura
  // em que se clicou (selecionada quando está entre os horários disponíveis). Pelo teclado
  // (detail 0) não há altura: vale o início da vaga.
  const agendar = (e: MouseEvent<HTMLButtonElement>) => {
    const deslocamento = e.detail === 0 ? 0 : e.clientY - e.currentTarget.getBoundingClientRect().top;
    const horaClicada = Math.floor(regua.paraMinuto(top + deslocamento) / 60) * 60;
    onNovoAgendamento({ professionalId, date: data, time: paraHoraTexto(Math.max(horaClicada, vaga.inicioMinutos)) });
  };

  return (
    <button
      type="button"
      onClick={agendar}
      aria-label={`Novo agendamento: ${paraHoraTexto(vaga.inicioMinutos)}, ${duracao} livre`}
      className={cn(
        'group/vaga absolute left-1.5 right-1.5 flex items-center justify-center overflow-hidden rounded-control border border-dashed border-line text-muted transition-[top,height,color,background-color] !duration-300 ease-out hover:bg-surface-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        comCancelado && 'pr-[50%]',
      )}
      style={{ top: top + 1, height: altura - 2 }}
    >
      {altura >= 20 && (
        <span className="truncate rounded bg-surface px-2 text-[11px] font-semibold leading-4 group-hover/vaga:bg-surface-2 group-hover/vaga:text-brand-text">
          {duracao} livre · Clique para agendar
        </span>
      )}
    </button>
  );
}

/** Horário ocupado que não é atendimento: almoço ou compromisso do Google. */
function BlocoOcupado({ bloqueio, regua, icone, texto }: { bloqueio: Bloqueio; regua: Regua; icone: string; texto: string }) {
  const { top, altura } = posicaoDoBloco(bloqueio.inicio, bloqueio.fim - bloqueio.inicio, regua);
  return (
    <div
      title={texto}
      className={cn(
        'absolute left-1 right-1 flex items-center justify-center overflow-hidden rounded-control border border-dashed border-line bg-surface-2',
        ANIMACAO_REGUA,
      )}
      style={{ top, height: altura }}
    >
      <span className={cn('flex items-center gap-1.5 font-semibold text-muted', altura >= 20 ? 'text-[12px] leading-4' : 'text-[10px] leading-none')}>
        {altura >= 20 && <Icon name={icone} size={16} />}
        {texto}
      </span>
    </div>
  );
}

export interface LinhaDoTempoProps {
  /** O que a grade desenha em bloco: o conjunto filtrado, como a lista do celular. */
  agendamentos: Appointment[];
  /**
   * O dia de onde sai a geometria da grade — colunas, régua de horas e buracos —, com o
   * filtro de profissional aplicado e o de status não. Buraco e horário de funcionamento
   * são fatos sobre o dia: tirados do conjunto filtrado, um filtro de status desenharia
   * "livre" em cima de um atendimento que existe e está só escondido, e encolheria a
   * régua. Sem a prop, vale o próprio `agendamentos`, como era.
   */
  agendamentosDoDia?: Appointment[];
  /**
   * Ids das profissionais do período, em ordem alfabética do conjunto inteiro. O tom de
   * cada uma sai da posição dela aqui, e não do índice da coluna, senão a mesma pessoa
   * pintaria de uma cor no chip e de outra na coluna quando um filtro tira alguém do
   * meio. Sem a prop, vale o índice local da coluna, como era.
   */
  ordemProfissionais?: string[];
  duracaoPadraoMinutos: number;
  /** Horário de funcionamento configurado; sem ele a régua cai na janela do arquivo. */
  horarioFuncionamento?: HorarioFuncionamento | null;
  actionLoading: string | null;
  /** Só o dia de hoje mostra a linha "Agora". */
  mostrarAgora?: boolean;
  onAcao: (agendamento: Appointment, acao: AcaoAgendamento) => void;
  onNovoAgendamento: (inicial?: InicialNovoAgendamento) => void;
  /** Almoço de cada profissional, por id: desenhado na coluna e ocupado nas vagas. */
  intervalos?: IntervalosPorProfissional;
  /** Compromissos do Google Agenda de cada profissional, por id (fase 7): bloco sem título. */
  ocupadoGoogle?: Record<string, Array<{ start: string; end: string }>>;
  /** Clique no bloco abre o painel de detalhes (agendamento-detalhes.html). */
  onAbrirDetalhes?: (agendamento: Appointment) => void;
  className?: string;
}

export function LinhaDoTempo({
  agendamentos,
  agendamentosDoDia,
  ordemProfissionais,
  duracaoPadraoMinutos,
  horarioFuncionamento,
  actionLoading,
  mostrarAgora = false,
  onAcao,
  onNovoAgendamento,
  intervalos,
  ocupadoGoogle,
  onAbrirDetalhes,
  className,
}: LinhaDoTempoProps) {
  // O relógio do aparelho só é lido depois da montagem: no servidor ele daria outra
  // hora e outro fuso, e a marca "Agora" apareceria em duas posições diferentes.
  const { prof } = useVocabulario();
  const [relogio, setRelogio] = useState<{ minutos: number; fuso: string } | null>(null);

  useEffect(() => {
    const ler = () => {
      const agora = new Date();
      setRelogio({
        minutos: agora.getHours() * 60 + agora.getMinutes(),
        fuso: fusoTexto(agora.getTimezoneOffset()),
      });
    };
    ler();
    // A hora aberta acompanha o relógio de quem deixa a agenda na tela o dia todo.
    const intervalo = setInterval(ler, 60_000);
    return () => clearInterval(intervalo);
  }, []);

  // A grade é do dia; os blocos são do conjunto filtrado. Uma coluna existe porque a
  // pessoa tem dia, não porque sobrou atendimento dela depois do filtro: a agenda dela
  // continua com os mesmos buracos, e apagar a coluna esconderia esses buracos.
  const doDia = agendamentosDoDia ?? agendamentos;
  const colunas = agruparPorProfissional(doDia, `Sem ${prof.s}`);
  if (colunas.length === 0) return null;

  /** Os blocos de cada coluna: só os atendimentos que passaram pelo filtro. */
  const listadosPorColuna = new Map(
    agruparPorProfissional(agendamentos).map((coluna) => [coluna.id, coluna.agendamentos]),
  );

  /** O tom é da pessoa, não da posição da coluna nesta lista já peneirada. */
  const tomDaColuna = (id: string, indiceLocal: number) => {
    const posicao = ordemProfissionais?.indexOf(id) ?? -1;
    return tomDoProfissional(posicao >= 0 ? posicao : indiceLocal);
  };

  const faixa = calcularFaixaHoras(doDia, duracaoPadraoMinutos, horarioFuncionamento);
  // A régua é do dia inteiro: um filtro de status não fecha a hora de quem só está escondido.
  const regua = calcularRegua(doDia, faixa, duracaoPadraoMinutos, mostrarAgora ? relogio?.minutos : null);
  const gridTemplateColumns = `68px repeat(${colunas.length}, minmax(0, 1fr))`;
  const agoraVisivel =
    mostrarAgora && relogio !== null && relogio.minutos >= faixa.inicioMinutos && relogio.minutos <= faixa.fimMinutos;

  return (
    <div className={cn('flex flex-col overflow-hidden rounded-card border border-line bg-surface', className)}>
      <div className="sticky top-0 z-20 grid border-b border-line bg-surface-2/60" style={{ gridTemplateColumns }}>
        <div className="flex items-center justify-center p-3 text-center text-[11px] font-bold text-muted">
          {relogio?.fuso}
        </div>
        {colunas.map((coluna, indice) => {
          const tom = tomDaColuna(coluna.id, indice);
          // A pílula conta o que a coluna desenha, como "N agendamentos" do cabeçalho:
          // com um filtro ligado ela pode ler "0 atendimentos" sobre o dia da pessoa.
          const total = listadosPorColuna.get(coluna.id)?.length ?? 0;
          return (
            <div key={coluna.id} className="flex items-center justify-between gap-2 border-l border-line px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {/* Decorativo: o nome vem escrito ao lado. */}
                <span aria-hidden="true" className="flex shrink-0">
                  <Avatar
                    name={coluna.nome}
                    size={36}
                    className={cn('text-[13px] font-bold ring-2', tom.fundo, tom.texto, tom.anel)}
                  />
                </span>
                <span className="truncate text-[17px] font-semibold leading-tight text-ink">{coluna.nome}</span>
              </div>
              <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold tabular-nums text-muted">
                {total} atendimento{total === 1 ? '' : 's'}
              </span>
            </div>
          );
        })}
      </div>

      <div className={cn('relative grid select-none', ANIMACAO_REGUA)} style={{ gridTemplateColumns, height: regua.alturaTotal }}>
        {/* Grade de fundo: uma linha cheia por hora e, na hora aberta, uma pontilhada na meia hora. */}
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {regua.horas.map(({ hora, topo, altura, aberta }) => (
            <div key={hora} className={cn('absolute inset-x-0 border-b border-line/50', ANIMACAO_REGUA)} style={{ top: topo, height: altura }}>
              {aberta && <div className="absolute top-1/2 w-full border-b border-dashed border-line/30" />}
            </div>
          ))}
        </div>

        {agoraVisivel && relogio && (
          <div
            className={cn('pointer-events-none absolute left-0 right-0 z-30 flex -translate-y-1/2 items-center', ANIMACAO_REGUA)}
            style={{ top: regua.paraPixel(relogio.minutos) }}
          >
            <span className="rounded-r bg-brand px-2 py-0.5 text-[11px] font-bold tabular-nums text-on-brand">
              {paraHoraTexto(relogio.minutos)} Agora
            </span>
            <div className="h-0.5 flex-1 bg-brand" />
          </div>
        )}

        {/* Régua de horas */}
        <div className="relative border-r border-line/70 pr-2 text-right text-[13px] font-semibold tabular-nums text-muted">
          {faixa.horas.map((hora) => (
            <div
              key={hora}
              className={cn('absolute right-2 leading-4', ANIMACAO_REGUA)}
              // A primeira e a última não passam da borda da grade.
              style={{ top: Math.min(Math.max(regua.paraPixel(hora * 60) - 8, 0), regua.alturaTotal - 16) }}
            >
              {paraHoraTexto(hora * 60)}
            </div>
          ))}
        </div>

        {colunas.map((coluna, indice) => {
          const almoco = bloqueioDoIntervalo(intervalos?.[coluna.id]);
          const doGoogle = (ocupadoGoogle?.[coluna.id] ?? []).map((f) => ({ inicio: paraMinutos(f.start), fim: paraMinutos(f.end) }));
          const listados = listadosPorColuna.get(coluna.id) ?? [];
          const lugares = organizarLadoALado(listados, duracaoPadraoMinutos);
          const cancelados = listados.filter((a) => a.status === 'cancelado');
          return (
          <div
            key={coluna.id}
            data-coluna={coluna.id}
            className={cn('relative p-1', indice < colunas.length - 1 && 'border-r border-line/70')}
          >
            {almoco && <BlocoOcupado bloqueio={almoco} regua={regua} icone="restaurant" texto="Almoço" />}
            {/* Compromisso pessoal do Google Agenda: só o ocupado, nunca o título (fase 7). */}
            {doGoogle.map((b) => (
              <BlocoOcupado key={`google-${b.inicio}`} bloqueio={b} regua={regua} icone="event_busy" texto="Ocupado (Google)" />
            ))}
            {calcularVagasLivres(
              coluna.agendamentos,
              faixa,
              duracaoPadraoMinutos,
              undefined,
              [...(almoco ? [almoco] : []), ...doGoogle],
            ).map((vaga) => (
              <BlocoVagaLivre
                key={`vaga-${vaga.inicioMinutos}`}
                vaga={vaga}
                regua={regua}
                comCancelado={cancelados.some((c) => {
                  const inicio = paraMinutos(c.time);
                  return inicio < vaga.inicioMinutos + vaga.duracaoMinutos
                    && inicio + duracaoReal(c, duracaoPadraoMinutos) > vaga.inicioMinutos;
                })}
                professionalId={coluna.agendamentos[0]?.professional_id || undefined}
                data={coluna.agendamentos[0]?.date.substring(0, 10)}
                onNovoAgendamento={onNovoAgendamento}
              />
            ))}
            {listados.map((agendamento) => (
              <BlocoAgendamento
                key={agendamento.id}
                agendamento={agendamento}
                duracaoMinutos={duracaoReal(agendamento, duracaoPadraoMinutos)}
                regua={regua}
                lugar={lugares.get(agendamento.id) ?? { indice: 0, total: 1 }}
                totalColunas={colunas.length}
                actionLoading={actionLoading}
                onAcao={onAcao}
                onAbrirDetalhes={onAbrirDetalhes}
              />
            ))}
          </div>
          );
        })}
      </div>
    </div>
  );
}
