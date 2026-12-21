import type { Metadata } from 'next';
import { PublicNavbar } from '@/components/marketing/PublicNavbar';
import { PublicFooter } from '@/components/marketing/PublicFooter';
import { SectionHeading } from '@/components/marketing/landing/SectionHeading';
import { ForcedLight } from '@/components/theme/ForcedLight';
import { FormularioEmbaixador } from '@/components/embaixadores/FormularioEmbaixador';
import { Icon } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Seja Embaixador - EasyAgenda+',
  description:
    'Programa de embaixadores do EasyAgenda+: divulgue a agenda online para o setor de beleza e use o plano de cortesia.',
  alternates: { canonical: '/embaixadores' },
};

// Espelham backend/src/modules/embaixadores/embaixadores.constantes.ts.
const ATIVOS = 3;
const DIAS_PARA_REPOR = 30;
const DESCONTO = 30;

const beneficios = [
  {
    icone: 'workspace_premium',
    titulo: 'Plano de cortesia',
    texto: 'Aprovado, você usa o EasyAgenda+ sem pagar por um período inicial, no plano definido na aprovação.',
  },
  {
    icone: 'autorenew',
    titulo: 'Grátis com 3 indicados ativos',
    texto: `Com ${ATIVOS} indicados ativos, você não paga a mensalidade do seu plano de cortesia, sem prazo para acabar.`,
  },
  {
    icone: 'percent',
    titulo: 'Desconto para quem você indica',
    texto: `Quem entra pelo seu link ou código ganha ${DESCONTO}% de desconto na primeira mensalidade dos planos Solo e Equipe.`,
  },
  {
    icone: 'campaign',
    titulo: 'Material de divulgação',
    texto: 'Artes para posts e stories e textos prontos para o WhatsApp, como inspiração. Você também pode usar suas próprias fotos.',
  },
];

const passos = [
  { titulo: 'Candidatura', texto: 'Preencha o formulário abaixo contando como pretende divulgar.' },
  { titulo: 'Análise', texto: 'Nossa equipe avalia cada candidatura e responde por e-mail.' },
  { titulo: 'Divulgação', texto: 'Aprovado, você recebe o seu link e o seu código por e-mail. Resultados e material ficam no menu "Embaixador" do seu painel.' },
  { titulo: 'Gratuidade', texto: `Chegou a ${ATIVOS} indicados ativos? Você continua sem pagar enquanto eles estiverem com a assinatura em dia.` },
];

const publico = [
  'Donos de barbearias, salões, esmalterias e clínicas de estética',
  'Profissionais de cabelo, unhas, cílios, sobrancelhas e estética',
  'Influenciadores e criadores de conteúdo do setor de beleza',
  'Educadores e escolas de cursos para profissionais da beleza',
];

const regras = [
  `A cortesia começa com um período definido na aprovação. Com ${ATIVOS} indicados ativos, ela continua enquanto eles estiverem ativos.`,
  `Se ficar com menos de ${ATIVOS}, você tem ${DIAS_PARA_REPOR} dias para repor. Depois disso, a cobrança volta. Quando tiver ${ATIVOS} ativos de novo, a gratuidade volta.`,
  'Quem se cadastra em até 60 dias depois de abrir o seu link, ou digita o seu código no cadastro, conta como indicação sua. Vale o primeiro link aberto.',
  `O desconto de ${DESCONTO}% vale uma vez por negócio, nos planos Solo e Equipe, e não soma com cupom: fica o maior desconto.`,
  'Indicado ativo é o negócio que já pagou uma mensalidade e está com a assinatura em dia. Teste grátis, cortesia, atraso e reembolso não contam. Quem cancela conta até o fim do mês pago.',
  'Indicar o próprio negócio, ou contas da mesma pessoa, não conta como indicação nem dá desconto.',
  'A divulgação precisa ser honesta: nada de spam, promessas que o sistema não cumpre ou uso da marca como se fosse a empresa.',
  'O EasyAgenda+ pode pausar ou encerrar a participação de quem descumprir estas regras.',
];

export default function EmbaixadoresPage() {
  return (
    <ForcedLight>
      <div className="min-h-screen bg-bg">
        <PublicNavbar />
        <main>
          <section className="mx-auto flex max-w-4xl flex-col items-center gap-5 px-4 pb-6 pt-10 text-center sm:px-6 lg:pt-12">
            <span className="rounded-full bg-brand/10 px-3 py-1 text-xs font-bold uppercase tracking-widest text-brand-text">
              Programa de embaixadores
            </span>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-5xl">
              Seja embaixador do EasyAgenda+
            </h1>
            <p className="max-w-2xl text-base text-muted sm:text-lg">
              Você conhece o setor de beleza e tem quem confie na sua indicação. Mostre a agenda online para outros
              negócios e use o EasyAgenda+ de cortesia.
            </p>
            <a
              href="#candidatura"
              className="rounded-xl bg-brand px-6 py-3 text-sm font-bold text-on-brand shadow-sm hover:opacity-90"
            >
              Quero me candidatar
            </a>
          </section>

          <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <SectionHeading
              eyebrow="O que você ganha"
              title="Benefícios de quem é embaixador"
              subtitle="Uma parceria simples: você divulga, nós cuidamos do resto."
            />
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {beneficios.map((b) => (
                <div key={b.titulo} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-6">
                  <Icon name={b.icone} size={28} className="text-brand" />
                  <h3 className="text-lg font-bold text-ink">{b.titulo}</h3>
                  <p className="text-sm text-muted">{b.texto}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <SectionHeading
              eyebrow="Como funciona"
              title="Como funciona"
              subtitle="Do formulário à gratuidade, em quatro passos."
            />
            <ol className="mt-10 grid gap-5 md:grid-cols-4">
              {passos.map((p, i) => (
                <li key={p.titulo} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-6">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-sm font-bold text-on-brand">
                    {i + 1}
                  </span>
                  <h3 className="font-bold text-ink">{p.titulo}</h3>
                  <p className="text-sm text-muted">{p.texto}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
            <SectionHeading
              eyebrow="Para quem é"
              title="Para todo o setor de beleza"
              subtitle="Não precisa ter milhares de seguidores: precisa ter quem confie em você."
            />
            <ul className="mt-8 grid gap-3 sm:grid-cols-2">
              {publico.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-ink">
                  <Icon name="check_circle" size={20} className="shrink-0 text-success" />
                  {item}
                </li>
              ))}
            </ul>
          </section>

          <section id="regras" className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
            <SectionHeading
              eyebrow="Regras do programa"
              title="Regras do programa"
              subtitle="Ao se candidatar, você concorda com estas regras."
            />
            <ul className="mt-8 flex flex-col gap-3">
              {regras.map((r) => (
                <li key={r} className="flex items-start gap-2 text-sm text-muted">
                  <Icon name="verified_user" size={18} className="mt-0.5 shrink-0 text-muted" />
                  {r}
                </li>
              ))}
            </ul>
          </section>

          <section id="candidatura" className="mx-auto max-w-3xl scroll-mt-24 px-4 pb-20 pt-12 sm:px-6">
            <SectionHeading
              eyebrow="Candidatura"
              title="Faça sua candidatura"
              subtitle="Leva uns 2 minutos. Você recebe a resposta por e-mail."
            />
            <div className="mt-8 rounded-2xl border border-line bg-surface p-6 sm:p-8">
              <FormularioEmbaixador modo="publico" />
            </div>
          </section>
        </main>
        <PublicFooter />
      </div>
    </ForcedLight>
  );
}
