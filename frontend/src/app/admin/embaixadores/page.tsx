'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Banner, Button, buttonVariants, Icon, Tabs, TabsList, TabsTrigger, Textarea } from '@/components/ui';
import { IndicacoesEmbaixador } from '@/components/admin/embaixadores/IndicacoesEmbaixador';
import { CAIXA } from '@/components/admin/formato';
import { adminApi } from '@/lib/adminApi';
import { cn } from '@/lib/cn';
import { formatDataNegocio } from '@/lib/formatters';
import { PERFIS, SEGMENTOS, type AcaoEmbaixador } from '@/types/embaixadores';
import type { AbaEmbaixadores, EmbaixadorAdmin } from '@/types/admin';

// Espelha MOTIVO_MIN de backend/src/modules/embaixadores/embaixadores.service.ts.
const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;

const ABAS: ReadonlyArray<{ valor: AbaEmbaixadores; rotulo: string; vazio: string }> = [
  { valor: 'pendentes', rotulo: 'Pendentes', vazio: 'Nenhuma candidatura esperando análise.' },
  { valor: 'aprovados', rotulo: 'Aprovados', vazio: 'Nenhum embaixador aprovado ainda.' },
  { valor: 'recusados', rotulo: 'Recusados', vazio: 'Nenhuma candidatura recusada.' },
];

const STATUS_ROTULO: Record<EmbaixadorAdmin['status'], string> = {
  pendente: 'Pendente',
  aprovado: 'Ativo',
  recusado: 'Recusado',
  pausado: 'Pausado',
  encerrado: 'Encerrado',
};

const rotuloDe = (lista: ReadonlyArray<{ valor: string; rotulo: string }>, valor: string) =>
  lista.find((i) => i.valor === valor)?.rotulo ?? valor;

const mensagemDeErro = (erro: unknown): string => {
  const e = (erro as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  if (typeof e === 'string' && e) return e;
  const msg = (e as { message?: unknown } | undefined)?.message;
  return typeof msg === 'string' && msg ? msg : 'Não foi possível concluir a ação. Tente de novo.';
};

interface CardProps {
  item: EmbaixadorAdmin;
  ocupado: boolean;
  onAcao: (acao: AcaoEmbaixador, motivo?: string) => Promise<boolean>;
}

function CardEmbaixadorAdmin({ item: e, ocupado, onAcao }: CardProps) {
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const motivoValido = motivo.trim().length >= MOTIVO_MIN;

  const detalhes = [
    rotuloDe(PERFIS, e.perfil),
    rotuloDe(SEGMENTOS, e.segmento),
    `${e.cidade}/${e.uf}`,
    e.jaUsa ? 'Já usa o EasyAgenda+' : null,
  ].filter(Boolean).join(' · ');

  return (
    <article className={cn(CAIXA, 'space-y-3 p-5')}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-ink">{e.nome}</h3>
          <p className="text-sm text-muted">{detalhes}</p>
        </div>
        <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold text-muted">
          {STATUS_ROTULO[e.status]}
        </span>
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">Apelido</dt>
        <dd className="font-semibold text-ink">{e.apelido}</dd>
        {e.redeSocial ? (
          <>
            <dt className="text-muted">Rede social</dt>
            <dd className="text-ink">
              {e.redeSocial}
              {e.seguidores !== null ? ` · ${e.seguidores.toLocaleString('pt-BR')} seguidores` : ''}
            </dd>
          </>
        ) : null}
        <dt className="text-muted">Contato</dt>
        <dd className="text-ink">{e.whatsapp} · {e.email}</dd>
        {e.negocio ? (
          <>
            <dt className="text-muted">Negócio</dt>
            <dd className="text-ink">{e.negocio}</dd>
          </>
        ) : null}
        <dt className="text-muted">Enviada em</dt>
        <dd className="text-ink">{formatDataNegocio(e.criadoEm)}</dd>
      </dl>

      <div className="rounded-control bg-surface-2 p-3 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Como pretende divulgar</p>
        <p className="mt-1 whitespace-pre-line text-ink">{e.planoDivulgacao}</p>
      </div>

      {e.status === 'aprovado' || e.status === 'pausado' || e.status === 'encerrado' ? <IndicacoesEmbaixador embaixador={e} /> : null}

      {e.motivoRecusa ? <p className="text-sm text-muted">Motivo da recusa: {e.motivoRecusa}</p> : null}

      {recusando ? (
        <div className="space-y-2">
          <label htmlFor={`motivo-${e.id}`} className="text-[13px] font-semibold text-ink">
            Motivo da recusa
          </label>
          <Textarea
            id={`motivo-${e.id}`}
            value={motivo}
            onChange={(ev) => setMotivo(ev.target.value)}
            maxLength={MOTIVO_MAX}
            rows={2}
          />
          <p className="text-xs text-muted">A pessoa recebe este motivo por e-mail. Mínimo de {MOTIVO_MIN} caracteres.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="danger"
              disabled={!motivoValido || ocupado}
              onClick={async () => { if (await onAcao('recusar', motivo.trim())) setRecusando(false); }}
            >
              Confirmar recusa
            </Button>
            <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => setRecusando(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 pt-1">
          {e.status === 'pendente' ? (
            <>
              <Button size="sm" disabled={ocupado} onClick={() => onAcao('aprovar')}>Aprovar</Button>
              <Button size="sm" variant="danger" disabled={ocupado} onClick={() => setRecusando(true)}>Recusar</Button>
            </>
          ) : null}
          {e.avisoWhatsapp ? (
            <a
              href={e.avisoWhatsapp}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 items-center gap-1.5 rounded-control bg-whatsapp px-3 text-[13px] font-semibold text-surface hover:bg-whatsapp/90 lg:h-9"
            >
              <Icon name="chat" size={16} />
              Avisar no WhatsApp
            </a>
          ) : null}
          {e.negocioId ? (
            <Link
              href={`/admin/negocios/${e.negocioId}`}
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Abrir negócio
            </Link>
          ) : null}
          {e.status === 'aprovado' ? (
            <Button size="sm" variant="secondary" disabled={ocupado} onClick={() => onAcao('pausar')}>Pausar</Button>
          ) : null}
          {e.status === 'pausado' ? (
            <Button size="sm" disabled={ocupado} onClick={() => onAcao('reativar')}>Reativar</Button>
          ) : null}
          {e.status === 'aprovado' || e.status === 'pausado' ? (
            <Button size="sm" variant="danger" disabled={ocupado} onClick={() => onAcao('encerrar')}>Encerrar</Button>
          ) : null}
        </div>
      )}
    </article>
  );
}

export default function AdminEmbaixadoresPage() {
  const [aba, setAba] = useState<AbaEmbaixadores>('pendentes');
  const [itens, setItens] = useState<EmbaixadorAdmin[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupadoId, setOcupadoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Descarta respostas de pedidos antigos quando a aba muda antes de a anterior responder.
  const pedidoAtual = useRef(0);

  const carregar = useCallback(async (alvo: AbaEmbaixadores) => {
    const pedido = ++pedidoAtual.current;
    try {
      const lista = await adminApi.listarEmbaixadores(alvo);
      if (pedido === pedidoAtual.current) setItens(lista);
    } catch (e) {
      if (pedido === pedidoAtual.current) setErro(mensagemDeErro(e));
    } finally {
      if (pedido === pedidoAtual.current) setCarregando(false);
    }
  }, []);

  useEffect(() => {
    setCarregando(true);
    setErro(null);
    setAviso(null);
    void carregar(aba);
  }, [aba, carregar]);

  const executar = async (id: string, acao: AcaoEmbaixador, motivo?: string): Promise<boolean> => {
    setOcupadoId(id);
    setErro(null);
    setAviso(null);
    try {
      const { emailEnviado } = await adminApi.decidirEmbaixador(id, acao, motivo);
      if (emailEnviado === false) {
        setAviso(
          acao === 'recusar'
            ? 'Candidatura recusada, mas o e-mail não saiu. Avise pelo WhatsApp na aba Recusados: a mensagem já leva o motivo.'
            : 'Embaixador aprovado, mas o e-mail não saiu. Avise pelo WhatsApp na aba Aprovados: a mensagem já leva o link.',
        );
      }
      return true;
    } catch (e) {
      setErro(mensagemDeErro(e));
      return false;
    } finally {
      await carregar(aba);
      setOcupadoId(null);
    }
  };

  const atual = ABAS.find((a) => a.valor === aba)!;

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-3xl font-black text-ink">Embaixadores</h1>
        <p className="mt-2 text-sm text-muted">
          Candidaturas ao programa. A cortesia é renovada para quem trouxer 3 pagantes no período.
        </p>
      </section>

      <Tabs value={aba} onValueChange={(v) => setAba(v as AbaEmbaixadores)}>
        <TabsList aria-label="Situação das candidaturas">
          {ABAS.map((a) => (
            <TabsTrigger key={a.valor} value={a.valor}>{a.rotulo}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {erro ? <Banner tone="danger" variant="inline">{erro}</Banner> : null}
      {aviso ? <Banner tone="warning" variant="inline">{aviso}</Banner> : null}

      {carregando ? (
        <p className="text-sm text-muted">Carregando...</p>
      ) : itens.length === 0 ? (
        <p className={cn(CAIXA, 'p-8 text-center text-sm text-muted')}>{atual.vazio}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {itens.map((e) => (
            <CardEmbaixadorAdmin
              key={e.id}
              item={e}
              ocupado={ocupadoId === e.id}
              onAcao={(acao, motivo) => executar(e.id, acao, motivo)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
