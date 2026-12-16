'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Icon, Modal, buttonVariants } from '@/components/ui';
import { Card } from '@/components/ui/Card';
import { embaixadoresApi } from '@/lib/embaixadores';
import { EMBAIXADOR_ITEM } from '@/lib/navigation';
import type { MinhaCandidatura, PainelEmbaixador, StatusEmbaixador } from '@/types/embaixadores';
import { FormularioEmbaixador } from './FormularioEmbaixador';

// Situação que substitui o convite quando já há candidatura (recusada pode tentar de novo).
const SITUACAO: Partial<Record<StatusEmbaixador, { titulo: string; texto: string; icone: string }>> = {
  pendente: {
    titulo: 'Candidatura em análise',
    texto: 'Recebemos seu pedido para ser embaixador. A resposta chega pelo WhatsApp informado.',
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

function resumo({ progresso, cadastros, pagantes }: PainelEmbaixador): string {
  if (progresso?.meta && !progresso.encerrado) {
    return `${progresso.pagantes} de ${progresso.meta} pagantes no período da sua cortesia.`;
  }
  return `${plural(cadastros, 'cadastro', 'cadastros')} e ${plural(pagantes, 'pagante', 'pagantes')} até agora.`;
}

/** Card de quem está ativo: uma linha de resultado e o caminho para o painel. */
function CardAtivo() {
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
    <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
}

type Estado = { tipo: 'carregando' } | { tipo: 'erro' } | { tipo: 'pronto'; minha: MinhaCandidatura | null };

export function CardEmbaixador({ nome, email }: CardEmbaixadorProps) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let cancelado = false;
    embaixadoresApi
      .minha()
      .then((minha) => { if (!cancelado) setEstado({ tipo: 'pronto', minha }); })
      // Silencioso: o card é um convite, não pode atrapalhar o painel.
      .catch(() => { if (!cancelado) setEstado({ tipo: 'erro' }); });
    return () => { cancelado = true; };
  }, []);

  if (estado.tipo !== 'pronto') return null;

  if (estado.minha?.status === 'aprovado') return <CardAtivo />;

  const situacao = estado.minha ? SITUACAO[estado.minha.status] : undefined;
  if (situacao) {
    return (
      <Card className="flex items-start gap-3">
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
      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
        description="A cortesia é renovada a cada período em que você trouxer 3 pagantes."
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
