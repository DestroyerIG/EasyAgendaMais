'use client';

import { useEffect, useState } from 'react';
import { Button, Icon, Modal } from '@/components/ui';
import { Card } from '@/components/ui/Card';
import { embaixadoresApi } from '@/lib/embaixadores';
import type { MinhaCandidatura, StatusEmbaixador } from '@/types/embaixadores';
import { FormularioEmbaixador } from './FormularioEmbaixador';

// Situação que substitui o convite quando já há candidatura (recusada pode tentar de novo).
const SITUACAO: Partial<Record<StatusEmbaixador, { titulo: string; texto: string; icone: string }>> = {
  pendente: {
    titulo: 'Candidatura em análise',
    texto: 'Recebemos seu pedido para ser embaixador. A resposta chega pelo WhatsApp informado.',
    icone: 'hourglass_top',
  },
  aprovado: {
    titulo: 'Você é embaixador do EasyAgenda+',
    texto: 'Obrigado por divulgar! Os próximos passos e o material de divulgação chegam pelo WhatsApp.',
    icone: 'workspace_premium',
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
