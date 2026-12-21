'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon, buttonVariants } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { AcaoComMotivoModal, type CampoEscolha } from '@/components/admin/AcaoComMotivoModal';
import { adminApi } from '@/lib/adminApi';
import { PLANOS_ADMIN, rotuloPlano } from '@/lib/adminRotulos';
import { cn } from '@/lib/cn';
import { getApiErrorMessage } from '@/utils/handleApiError';
import type { CortesiaDetalhe, DetalheNegocio, PrazoCortesia } from '@/types/admin';

type Negocio = DetalheNegocio['negocio'];

type TipoAcao =
  | 'concederCortesia' | 'renovarCortesia' | 'encerrarCortesia'
  | 'estender' | 'bloquear' | 'desbloquear' | 'sincronizar' | 'valorSalao' | 'valorAnualSalao' | 'plano' | 'status' | 'cancelar' | 'excluir';

/** Status de assinatura aceitos por PATCH /admin/subscriptions/:id/status. */
const STATUS_ASSINATURA: Array<{ valor: string; rotulo: string }> = [
  { valor: 'active', rotulo: 'Ativa (active)' },
  { valor: 'trialing', rotulo: 'Em teste (trialing)' },
  { valor: 'pending', rotulo: 'Pendente (pending)' },
  { valor: 'past_due', rotulo: 'Em atraso (past_due)' },
  { valor: 'unpaid', rotulo: 'Não paga (unpaid)' },
  { valor: 'canceled', rotulo: 'Cancelada (canceled)' },
  { valor: 'incomplete', rotulo: 'Incompleta (incomplete)' },
];

/** Prazos aceitos por POST /admin/tenants/:id/cortesia. */
const ESCOLHA_PRAZO: CampoEscolha = {
  rotulo: 'Prazo',
  opcoes: [
    { valor: '1', rotulo: '1 mês' },
    { valor: '3', rotulo: '3 meses' },
    { valor: '6', rotulo: '6 meses' },
    { valor: '12', rotulo: '12 meses' },
    { valor: 'sem_prazo', rotulo: 'Sem prazo' },
  ],
  inicial: '3',
};
const prazoDe = (valor?: string): PrazoCortesia =>
  (valor === 'sem_prazo' ? null : Number(valor ?? ESCOLHA_PRAZO.inicial) as PrazoCortesia);
const MOTIVO_MINIMO_CORTESIA = 5;
const AVISO_COBRANCA =
  'Com prazo, a cobrança do cartão vai para o fim da cortesia. Sem prazo, a assinatura no Asaas é cancelada. Pix em aberto é cancelado.';

interface Config {
  rotulo: string;
  icone: string;
  descricao: string;
  rotuloConfirmar: string;
  /** Texto do aviso de sucesso. Pode depender da resposta da ação. */
  sucesso: string | ((resultado: unknown) => string);
  perigo?: boolean;
  /** O operador digita este texto para liberar o botão de confirmar. */
  textoDeConfirmacao?: string;
  /** O negócio deixa de existir: depois do sucesso, volta para a lista. */
  voltarParaLista?: boolean;
  campoDias?: boolean;
  campoEscolha?: CampoEscolha;
  campoValor?: boolean | string;
  segundaEscolha?: CampoEscolha;
  motivoMinimo?: number;
  executar: (motivo: string, dias?: number, escolha?: string, valor?: number, segunda?: string) => Promise<unknown>;
}

function configuracoes(n: Negocio): Record<TipoAcao, Config> {
  const id = n.id;
  return {
    concederCortesia: {
      rotulo: 'Conceder cortesia',
      icone: 'workspace_premium',
      descricao: `${n.nome} usa o plano escolhido sem pagar. O prazo conta a partir do fim do período já pago. ${AVISO_COBRANCA}`,
      rotuloConfirmar: 'Conceder cortesia',
      sucesso: 'Cortesia concedida.',
      motivoMinimo: MOTIVO_MINIMO_CORTESIA,
      campoEscolha: {
        rotulo: 'Plano',
        opcoes: PLANOS_ADMIN.map((p) => ({ valor: p, rotulo: rotuloPlano(p) })),
        inicial: PLANOS_ADMIN.includes(n.plano) ? n.plano : '',
      },
      segundaEscolha: ESCOLHA_PRAZO,
      executar: (motivo, _dias, plano, _valor, prazo) =>
        adminApi.concederCortesia(id, plano ?? n.plano, prazoDe(prazo), motivo),
    },
    renovarCortesia: {
      rotulo: 'Renovar cortesia',
      icone: 'autorenew',
      descricao: `O novo período de ${n.nome} começa quando o atual termina, no mesmo plano. ${AVISO_COBRANCA}`,
      rotuloConfirmar: 'Renovar cortesia',
      sucesso: 'Cortesia renovada.',
      motivoMinimo: MOTIVO_MINIMO_CORTESIA,
      segundaEscolha: ESCOLHA_PRAZO,
      executar: (motivo, _dias, _escolha, _valor, prazo) => adminApi.renovarCortesia(id, prazoDe(prazo), motivo),
    },
    encerrarCortesia: {
      rotulo: 'Encerrar cortesia',
      icone: 'event_busy',
      descricao: `A cortesia de ${n.nome} acaba agora e o plano anterior volta. Dias já pagos continuam valendo. Se a cobrança do cartão foi adiada, ela passa a vencer hoje (ou no fim dos dias pagos). Sem assinatura nem dias pagos, o acesso fica bloqueado até assinar. Para não cobrar o cartão, cancele a assinatura antes.`,
      rotuloConfirmar: 'Encerrar cortesia',
      sucesso: 'Cortesia encerrada.',
      perigo: true,
      motivoMinimo: MOTIVO_MINIMO_CORTESIA,
      executar: (motivo) => adminApi.encerrarCortesia(id, motivo),
    },
    estender: {
      rotulo: 'Estender teste grátis',
      icone: 'more_time',
      descricao: `O teste grátis de ${n.nome} ganha mais dias, sem cobrança.`,
      rotuloConfirmar: 'Estender teste',
      sucesso: 'Teste grátis estendido.',
      campoDias: true,
      executar: (motivo, dias) => adminApi.extendTrial(id, dias ?? 0, motivo),
    },
    valorSalao: {
      rotulo: 'Definir valor do Salão',
      icone: 'payments',
      descricao: `O Salão é sob consulta. Com o valor combinado, ${n.nome} pode assinar o Salão no Pix ou no cartão por esse valor; se já estiver no Salão no cartão, a assinatura passa para o valor novo.`,
      rotuloConfirmar: 'Definir valor',
      sucesso: 'Valor do Salão definido.',
      campoValor: true,
      executar: (motivo, _dias, _escolha, valor) => adminApi.definirValorSalao(id, valor ?? 0, motivo),
    },
    valorAnualSalao: {
      rotulo: 'Definir valor anual do Salão',
      icone: 'event_available',
      descricao: `Valor total de 12 meses do Salão combinado com ${n.nome}. Vale para a próxima compra ou renovação anual.`,
      rotuloConfirmar: 'Definir valor anual',
      sucesso: 'Valor anual do Salão definido.',
      campoValor: 'Valor do ano (R$)',
      executar: (motivo, _dias, _escolha, valor) => adminApi.definirValorAnualSalao(id, valor ?? 0, motivo),
    },
    bloquear: {
      rotulo: 'Bloquear acesso',
      icone: 'lock',
      descricao: `O painel e a página pública de ${n.nome} ficam fora do ar até o desbloqueio.`,
      rotuloConfirmar: 'Bloquear acesso',
      sucesso: 'Acesso bloqueado.',
      perigo: true,
      executar: (motivo) => adminApi.blockTenant(id, motivo),
    },
    desbloquear: {
      rotulo: 'Desbloquear acesso',
      icone: 'lock_open',
      descricao: `${n.nome} volta a acessar o painel e a página pública.`,
      rotuloConfirmar: 'Desbloquear acesso',
      sucesso: 'Acesso desbloqueado.',
      executar: (motivo) => adminApi.unblockTenant(id, motivo),
    },
    sincronizar: {
      rotulo: 'Sincronizar com o gateway',
      icone: 'sync',
      descricao: 'Busca no gateway o estado atual da assinatura e atualiza o EasyAgenda+.',
      rotuloConfirmar: 'Sincronizar',
      sucesso: 'Assinatura sincronizada com o gateway.',
      executar: (motivo) => adminApi.resyncSubscription(id, motivo),
    },
    plano: {
      rotulo: 'Mudar plano',
      icone: 'swap_horiz',
      descricao: 'Muda o plano da assinatura direto no EasyAgenda+.',
      rotuloConfirmar: 'Mudar plano',
      sucesso: 'Plano alterado.',
      campoEscolha: {
        rotulo: 'Plano',
        opcoes: PLANOS_ADMIN.map((p) => ({ valor: p, rotulo: rotuloPlano(p) })),
        // Plano fora do catálogo: sem escolha inicial, o operador escolhe.
        inicial: PLANOS_ADMIN.includes(n.plano) ? n.plano : '',
      },
      executar: (motivo, _dias, plano) => adminApi.overrideSubscriptionPlan(id, plano ?? n.plano, motivo),
    },
    status: {
      rotulo: 'Mudar status',
      icone: 'tune',
      descricao: 'Muda o status da assinatura direto no EasyAgenda+.',
      rotuloConfirmar: 'Mudar status',
      sucesso: 'Status da assinatura alterado.',
      campoEscolha: {
        rotulo: 'Status da assinatura',
        opcoes: STATUS_ASSINATURA,
        inicial: STATUS_ASSINATURA.some((s) => s.valor === n.statusAssinatura) ? n.statusAssinatura : 'active',
      },
      executar: (motivo, _dias, status) => adminApi.overrideSubscriptionStatus(id, status ?? n.statusAssinatura, motivo),
    },
    cancelar: {
      rotulo: 'Cancelar assinatura',
      icone: 'cancel',
      descricao: `A assinatura de ${n.nome} é cancelada.`,
      rotuloConfirmar: 'Cancelar assinatura',
      sucesso: 'Assinatura cancelada.',
      perigo: true,
      executar: (motivo) => adminApi.cancelSubscriptionAdmin(id, motivo),
    },
    excluir: {
      rotulo: 'Excluir definitivamente',
      icone: 'delete_forever',
      descricao: `Apaga ${n.nome} de vez: o login de todas as pessoas, a agenda, os clientes e o histórico. A assinatura no gateway é cancelada antes. O e-mail ${n.email} fica livre para um cadastro novo. Não dá para desfazer.`,
      rotuloConfirmar: 'Excluir definitivamente',
      sucesso: 'Negócio excluído. O e-mail está livre para um cadastro novo.',
      perigo: true,
      textoDeConfirmacao: n.email,
      voltarParaLista: true,
      executar: (motivo) => adminApi.excluirDefinitivo(id, n.email, motivo),
    },
  };
}

interface Props {
  negocio: Negocio;
  cortesiaAtual?: CortesiaDetalhe | null;
  /** Chamado depois de uma ação bem-sucedida: a tela recarrega o detalhe e a auditoria. */
  onConcluido: () => void;
}

export function AcoesSuperAdmin({ negocio, cortesiaAtual = null, onConcluido }: Props) {
  const { showToast } = useToast();
  const router = useRouter();
  const [aberta, setAberta] = useState<TipoAcao | null>(null);
  const [enviando, setEnviando] = useState(false);

  const config = configuracoes(negocio);
  // Bloqueado pelo admin: primeiro desbloquear (o servidor também recusa).
  const deCortesia: TipoAcao[] = negocio.status === 'bloqueado_admin'
    ? []
    : cortesiaAtual ? ['renovarCortesia', 'encerrarCortesia'] : ['concederCortesia'];
  const visiveis: TipoAcao[] = [
    ...deCortesia,
    // A regra (status normalizado, sem assinatura no gateway) vem do backend, a mesma da rota.
    ...(negocio.podeEstenderTeste ? (['estender'] as const) : []),
    negocio.status === 'bloqueado_admin' ? 'desbloquear' : 'bloquear',
    'sincronizar',
    'valorSalao',
    'valorAnualSalao',
    // Em cortesia, plano e status são os dela.
    ...(cortesiaAtual ? [] : (['plano', 'status'] as const)),
    'cancelar',
    ...(negocio.email ? (['excluir'] as const) : []),
  ];

  const confirmar = async (motivo: string, dias?: number, escolha?: string, valor?: number, segunda?: string) => {
    if (!aberta) return;
    const acao = config[aberta];
    setEnviando(true);
    try {
      const resultado = await acao.executar(motivo, dias, escolha, valor, segunda);
      showToast(typeof acao.sucesso === 'function' ? acao.sucesso(resultado) : acao.sucesso, 'success');
      setAberta(null);
      if (acao.voltarParaLista) router.push('/admin/negocios');
      else onConcluido();
    } catch (e) {
      showToast(getApiErrorMessage(e, 'Não foi possível concluir a ação.'), 'error');
    } finally {
      setEnviando(false);
    }
  };

  const atual = aberta ? config[aberta] : null;

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4 lg:flex-row lg:items-center lg:justify-between">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-muted">
        <Icon name="admin_panel_settings" size={18} />
        Ações do SuperAdmin
      </p>
      <div className="flex flex-wrap gap-2">
        {visiveis.map((tipo) => {
          const c = config[tipo];
          return (
            <button
              key={tipo}
              type="button"
              onClick={() => setAberta(tipo)}
              className={cn(
                buttonVariants({ variant: 'secondary', size: 'sm' }),
                'gap-1.5',
                c.perigo && 'border-danger/40 text-danger hover:bg-danger/12',
              )}
            >
              <Icon name={c.icone} size={18} />
              {c.rotulo}
            </button>
          );
        })}
      </div>

      {atual && (
        <AcaoComMotivoModal
          titulo={atual.rotulo}
          descricao={atual.descricao}
          rotuloConfirmar={atual.rotuloConfirmar}
          perigo={atual.perigo}
          campoDias={atual.campoDias}
          campoEscolha={atual.campoEscolha}
          campoValor={atual.campoValor}
          segundaEscolha={atual.segundaEscolha}
          motivoMinimo={atual.motivoMinimo}
          textoDeConfirmacao={atual.textoDeConfirmacao}
          enviando={enviando}
          onConfirmar={(motivo, dias, escolha, valor, segunda) => void confirmar(motivo, dias, escolha, valor, segunda)}
          onFechar={() => setAberta(null)}
        />
      )}
    </div>
  );
}
