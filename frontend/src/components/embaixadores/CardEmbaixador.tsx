'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { Button, Icon, IconButton, Modal, buttonVariants } from '@/components/ui';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/cn';
import { formatDataNegocio } from '@/lib/formatters';
import { embaixadoresApi } from '@/lib/embaixadores';
import { EMBAIXADOR_ITEM } from '@/lib/navigation';
import type { MinhaCandidatura, PainelEmbaixador, SituacaoAviso, StatusEmbaixador } from '@/types/embaixadores';
import { FormularioEmbaixador } from './FormularioEmbaixador';

// Situação que substitui o convite quando já há candidatura (recusada pode tentar de novo).
const SITUACAO: Partial<Record<StatusEmbaixador, { titulo: string; texto: string; icone: string }>> = {
  pendente: {
    titulo: 'Candidatura em análise',
    texto: 'Recebemos seu pedido para ser embaixador. A resposta chega no e-mail informado.',
    icone: 'hourglass_top',
  },
  pausado: {
    titulo: 'Participação de embaixador pausada',
    texto: 'Fale com o suporte para retomar sua participação no programa.',
    icone: 'pause_circle',
  },
  encerrado: {
    titulo: 'Participação de embaixador encerrada',
    texto: 'Sua participação no programa de embaixadores foi encerrada.',
    icone: 'block',
  },
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function resumo({ gratuidade, ativos, meta, cadastros, pagantes }: PainelEmbaixador): string {
  if (gratuidade?.situacao === 'automatica') return `Grátis: você tem ${plural(ativos, 'indicado ativo', 'indicados ativos')}.`;
  if (gratuidade?.situacao === 'repor' && gratuidade.fim) {
    return `${ativos} de ${meta} indicados ativos. Reponha até ${formatDataNegocio(gratuidade.fim)}.`;
  }
  if (gratuidade?.situacao === 'inicial') return `${ativos} de ${meta} indicados ativos.`;
  return `${plural(cadastros, 'cadastro', 'cadastros')} e ${plural(pagantes, 'pagante', 'pagantes')} até agora.`;
}

/** X no canto do card. Sem `onFechar` (página Embaixador), o card não fecha. */
function BotaoFechar({ onFechar }: { onFechar?: () => void }) {
  if (!onFechar) return null;
  return (
    <div className="absolute right-2 top-2">
      <IconButton icon={X} label="Fechar aviso" onClick={onFechar} />
    </div>
  );
}

/** Card de quem está ativo: uma linha de resultado e o caminho para o painel. */
function CardAtivo({ onFechar }: { onFechar?: () => void }) {
  const [linha, setLinha] = useState('Seu link, seus resultados e o material de divulgação estão no seu painel.');

  useEffect(() => {
    let cancelado = false;
    embaixadoresApi
      .painel()
      .then((p) => { if (p && !cancelado) setLinha(resumo(p)); })
      .catch(() => { /* fica o texto padrão: o card continua útil sem o número */ });
    return () => { cancelado = true; };
  }, []);

  return (
    <Card className={cn('relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', onFechar && 'pr-14 sm:pr-14')}>
      <BotaoFechar onFechar={onFechar} />
      <div className="flex items-start gap-3">
        <Icon name="workspace_premium" size={24} className="mt-0.5 shrink-0 text-brand" />
        <div className="flex flex-col gap-1">
          <span className="font-bold text-ink">Você é embaixador do EasyAgenda+</span>
          <span className="text-sm text-muted">{linha}</span>
        </div>
      </div>
      <Link href={EMBAIXADOR_ITEM.href} className={buttonVariants({ variant: 'secondary', className: 'shrink-0' })}>
        Ver meu painel
      </Link>
    </Card>
  );
}

export interface CardEmbaixadorProps {
  nome?: string;
  email?: string;
  /** Tela Hoje: dá para fechar, e o aviso só volta se a situação mudar. */
  dispensavel?: boolean;
}

type Estado = { tipo: 'carregando' } | { tipo: 'erro' } | { tipo: 'pronto'; minha: MinhaCandidatura | null };

const situacaoDe = (minha: MinhaCandidatura | null): SituacaoAviso => minha?.status ?? 'convite';

export function CardEmbaixador({ nome, email, dispensavel = false }: CardEmbaixadorProps) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const [fechado, setFechado] = useState<SituacaoAviso | null>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let cancelado = false;
    Promise.all([embaixadoresApi.minha(), dispensavel ? embaixadoresApi.aviso() : null])
      .then(([minha, aviso]) => {
        if (cancelado) return;
        setFechado(aviso?.fechado ?? null);
        setEstado({ tipo: 'pronto', minha });
        // As boas-vindas de quem foi aprovado aparecem uma vez só: depois, fica o menu Embaixador.
        if (dispensavel && minha?.status === 'aprovado' && aviso?.fechado !== 'aprovado') {
          embaixadoresApi.fecharAviso('aprovado').catch(() => { /* aparece mais uma vez na próxima visita */ });
        }
      })
      // Silencioso: o card é um convite, não pode atrapalhar o painel.
      .catch(() => { if (!cancelado) setEstado({ tipo: 'erro' }); });
    return () => { cancelado = true; };
  }, [dispensavel]);

  if (estado.tipo !== 'pronto') return null;

  const atual = situacaoDe(estado.minha);
  if (dispensavel && fechado === atual) return null;

  const onFechar = dispensavel
    ? () => {
        setFechado(atual);
        embaixadoresApi.fecharAviso(atual).catch(() => { /* sem rede: some só nesta visita */ });
      }
    : undefined;

  if (estado.minha?.status === 'aprovado') return <CardAtivo onFechar={onFechar} />;

  const situacao = estado.minha ? SITUACAO[estado.minha.status] : undefined;
  if (situacao) {
    return (
      <Card className={cn('relative flex items-start gap-3', onFechar && 'pr-14 sm:pr-14')}>
        <BotaoFechar onFechar={onFechar} />
        <Icon name={situacao.icone} size={24} className="mt-0.5 shrink-0 text-brand" />
        <div className="flex flex-col gap-1">
          <span className="font-bold text-ink">{situacao.titulo}</span>
          <span className="text-sm text-muted">{situacao.texto}</span>
        </div>
      </Card>
    );
  }

  return (
    <>
      <Card className={cn('relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', onFechar && 'pr-14 sm:pr-14')}>
        <BotaoFechar onFechar={onFechar} />
        <div className="flex items-start gap-3">
          <Icon name="campaign" size={24} className="mt-0.5 shrink-0 text-brand" />
          <div className="flex flex-col gap-1">
            <span className="font-bold text-ink">Indique e ganhe</span>
            <span className="text-sm text-muted">
              Seja embaixador do EasyAgenda+: indique outros negócios de beleza e use o sistema de cortesia.
            </span>
          </div>
        </div>
        <Button variant="secondary" className="shrink-0" onClick={() => setAberto(true)}>
          Quero ser embaixador
        </Button>
      </Card>
      <Modal
        isOpen={aberto}
        onClose={() => setAberto(false)}
        title="Seja embaixador"
        icon="campaign"
        description="Com 3 indicados ativos, você não paga a mensalidade."
        size="lg"
      >
        <FormularioEmbaixador
          modo="dono"
          valoresIniciais={{ nome, email }}
          onEnviado={() => setEstado({ tipo: 'pronto', minha: { status: 'pendente', apelido: '' } })}
        />
      </Modal>
    </>
  );
}
