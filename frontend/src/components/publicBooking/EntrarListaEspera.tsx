'use client';

import { useState, type FormEvent } from 'react';
import axios from 'axios';
import { Button, Icon } from '@/components/ui';
import { dataPorExtenso } from '@/lib/agendamentoPublico';
import { publicBookingApi, type PeriodoListaEspera } from '@/lib/publicBooking';
import { getApiErrorMessage } from '@/utils/handleApiError';

const PERIODOS: Array<{ valor: PeriodoListaEspera; rotulo: string }> = [
  { valor: 'qualquer', rotulo: 'Qualquer período' },
  { valor: 'manha', rotulo: 'Manhã' },
  { valor: 'tarde', rotulo: 'Tarde' },
  { valor: 'noite', rotulo: 'Noite' },
];

const CAMPO = 'h-11 rounded-control border border-line bg-bg px-3.5 text-[15px] font-normal text-ink focus:border-brand focus:bg-surface focus:outline-none';

/** Dia cheio: a própria cliente entra na lista de espera daquele dia. */
export function EntrarListaEspera({
  slug, serviceId, professionalId, data, negocio, nome, telefone, onNome, onTelefone, onAbriuVaga,
}: {
  slug: string;
  serviceId: string;
  professionalId: string;
  data: string;
  negocio: string;
  nome: string;
  telefone: string;
  onNome: (nome: string) => void;
  onTelefone: (telefone: string) => void;
  /** O dia deixou de estar cheio enquanto ela preenchia. */
  onAbriuVaga: (mensagem: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [periodo, setPeriodo] = useState<PeriodoListaEspera>('qualquer');
  const [enviando, setEnviando] = useState(false);
  const [inscrita, setInscrita] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      await publicBookingApi.entrarNaListaDeEspera(slug, {
        serviceId, professionalId, date: data, clientName: nome, clientPhone: telefone, period: periodo,
      });
      setInscrita(true);
    } catch (err) {
      const mensagem = getApiErrorMessage(err, 'Não foi possível entrar na lista de espera. Tente novamente.');
      if (axios.isAxiosError(err) && err.response?.status === 409) onAbriuVaga(mensagem);
      else setErro(mensagem);
    } finally {
      setEnviando(false);
    }
  };

  if (inscrita) {
    return (
      <div role="status" className="mt-3 flex items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-sm">
        <Icon name="check_circle" className="mt-0.5 shrink-0 text-success-text" />
        <p className="text-sm leading-relaxed text-ink">
          <strong className="font-semibold">Pronto! Você está na lista de espera de {dataPorExtenso(data)}.</strong>
          {' '}Seu pedido ficou registrado com {negocio}.
        </p>
      </div>
    );
  }

  if (!aberto) {
    return (
      <Button type="button" variant="secondary" fullWidth className="mt-3" onClick={() => setAberto(true)}>
        <Icon name="notifications" />
        Me avise se abrir vaga
      </Button>
    );
  }

  return (
    <form onSubmit={enviar} aria-label="Lista de espera" className="mt-3 flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4 shadow-sm">
      <div>
        <h3 className="text-base font-bold text-ink">Entrar na lista de espera</h3>
        <p className="mt-0.5 text-sm text-muted">Usamos seu WhatsApp só para falar sobre esta vaga.</p>
      </div>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
        Seu nome completo
        <input required minLength={2} autoComplete="name" placeholder="Seu nome" value={nome} onChange={(e) => onNome(e.target.value)} className={CAMPO} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
        WhatsApp (com DDD)
        <input required type="tel" autoComplete="tel" placeholder="Seu WhatsApp" value={telefone} onChange={(e) => onTelefone(e.target.value)} className={CAMPO} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
        Melhor período
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value as PeriodoListaEspera)} className={CAMPO}>
          {PERIODOS.map((p) => <option key={p.valor} value={p.valor}>{p.rotulo}</option>)}
        </select>
      </label>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      <Button type="submit" fullWidth loading={enviando} disabled={enviando || !nome.trim() || !telefone.trim()}>
        Entrar na lista
      </Button>
    </form>
  );
}
