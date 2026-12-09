import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { PublicNavbar } from '@/components/marketing/PublicNavbar';
import { PublicFooter } from '@/components/marketing/PublicFooter';
import { PricingPlansSection } from '@/components/marketing/PricingPlansSection';
import { ForcedLight } from '@/components/theme/ForcedLight';
import { Icon } from '@/components/ui';
import { buscarDepoimentosPublicos } from '@/lib/server/depoimentosPublicos';
import { Hero } from '@/components/marketing/landing/Hero';
import { WhatsAppSimulator } from '@/components/marketing/landing/WhatsAppSimulator';
import { RoiCalculator } from '@/components/marketing/landing/RoiCalculator';
import { SectionHeading } from '@/components/marketing/landing/SectionHeading';
import { dadosEstruturadosHome } from '@/components/marketing/landing/dadosEstruturadosHome';
import { siteUrl } from '@/lib/siteUrl';
import easyAgendaLogo from '@/icons/easyagenda-logo.png';

const painPoints = [
  {
    icone: 'block',
    tag: 'Dor 01: Faltas e desculpas de última hora',
    title: 'Cobrança de sinal obrigatório via Pix direto na sua conta',
    description:
      'Quem paga com antecedência comparece. Você define o percentual do sinal em cada serviço. Quem agenda pelo seu link recebe o Pix copia e cola na hora, e você confirma o pagamento no painel.',
    panelLabel: 'Configuração de Sinal Pix',
    panelBadge: 'Definido por serviço',
    panelRow: { title: 'Depósito de Reserva', subtitle: 'Cobrado no agendamento pelo link', value: '30% do serviço' },
    panelFoot: { icone: 'verified_user', text: 'Taxa de no-show menor', tone: 'text-whatsapp-text' },
  },
  {
    icone: 'radar',
    tag: 'Dor 02: Cliente que esquece de agendar a manutenção',
    title: 'Hora de voltar: o convite de retorno no tempo certo',
    description:
      'Você liga a automação e escolhe o prazo: o intervalo de cada cliente ou um número fixo de dias (21 por padrão). Quando chega a hora, o cliente recebe o convite no WhatsApp, antes de procurar a concorrência.',
    panelLabel: 'Hora de voltar (21 dias)',
    panelBadge: '3 alertas hoje',
    panelRow: { title: 'Cliente Exemplo', subtitle: 'Último serviço: Manutenção (21 dias atrás)', value: 'WhatsApp enviado' },
    panelFoot: null,
  },
  {
    icone: 'hourglass_top',
    tag: 'Dor 03: Horário vago por cancelamento emergencial',
    title: 'Lista de espera que avisa quem quer a vaga',
    description:
      'Com a automação ligada, quando alguém desmarca com pelo menos 1 hora de antecedência, o EasyAgenda+ avisa no WhatsApp até 1, 3 ou 5 clientes da lista que combinam com o horário, com o link para agendar. Quem agendar primeiro fica com a vaga.',
    panelLabel: 'Desistência detectada: Sex 16:30',
    panelBadge: 'Vaga aberta',
    panelRow: { title: '4 clientes na lista de espera', subtitle: 'Aviso para as 3 primeiras que combinam com o horário', value: '3 avisos enviados' },
    panelFoot: null,
  },
  {
    icone: 'account_balance_wallet',
    tag: 'Dor 04: Brigas no fim do mês e papel de pão',
    title: 'Fechamento de caixa e rateio de comissões automático',
    description:
      'Separação exata de pagamentos em Pix, cartão ou dinheiro, com divisão automática conforme as regras do seu negócio. Comissões nos planos Equipe e Salão.',
    panelLabel: 'Extrato Diário da Equipe',
    panelBadge: 'Total: R$ 1.820,00',
    panelRow: { title: 'Salão (50%)', subtitle: '', value: 'R$ 910,00' },
    panelFoot: null,
  },
  {
    icone: 'group',
    tag: 'Dor 05: Profissionais sem visibilidade ou vendo dados sensíveis',
    title: 'Acesso individual e seguro para cada parceiro',
    description:
      'Cada colaborador acessa o próprio painel e visualiza apenas seus agendamentos e extrato de comissões, sem acessar o faturamento geral do negócio. Nos planos Equipe e Salão.',
    panelLabel: 'Permissões Segmentadas',
    panelBadge: '',
    panelRow: { title: 'Faturamento total do estabelecimento', subtitle: '', value: 'Oculto para parceiro' },
    panelFoot: { icone: 'lock', text: 'Apenas dados individuais liberados na conta do parceiro', tone: 'text-status-confirmed' },
  },
];

const beforeItems = [
  'Mensagens acumuladas à noite e no domingo roubando o descanso da sua família.',
  'Faltas sem aviso prévio e horário nobre perdido que nunca mais é recuperado.',
  'Cliente esquecendo a data marcada porque você não teve tempo de mandar mensagem.',
  'Brigas no fim do mês por comissão anotada em papel e divergências no caixa.',
  'Sem histórico técnico do que o cliente fez em atendimentos anteriores.',
];

const afterItems = [
  'Agendamento ativo 24 horas por dia sem você precisar encostar no celular durante a rotina.',
  'Sinal via Pix no agendamento pelo link, que desestimula a falta.',
  'Lembrete automático no WhatsApp 2 horas antes ou na véspera, como você preferir.',
  'Comissões calculadas automaticamente nos planos Equipe e Salão.',
  'Ficha técnica, preferências e histórico organizados por cliente.',
];

// Só depoimentos REAIS, de donos que autorizaram a publicação. Nada de texto inventado aqui.
// A coleta e a aprovação pelo SuperAdmin estão em docs/superpowers/specs/2026-11-04-depoimentos-reais-design.md;
// Sem depoimentos suficientes (ou backend fora), a seção não aparece.

/** A seção de depoimentos só aparece com pelo menos esta quantidade. */
const MIN_DEPOIMENTOS_NA_LANDING = 3;

const faqItems = [
  {
    question: 'Serve para o meu tipo de negócio?',
    answer:
      'Sim! O EasyAgenda+ foi desenhado especificamente para negócios baseados em agendamento pontual de serviços. Ele atende barbearias, esmalterias, designers de sobrancelhas e cílios, salões de cabeleireiro, clínicas de estética e estúdios de massoterapia, quer você trabalhe sozinho ou lidere uma equipe.',
  },
  {
    question: 'Preciso comprar outro chip para usar o WhatsApp?',
    answer:
      'Não! A plataforma se conecta diretamente ao seu número de WhatsApp atual através de um QR Code simples, igual ao WhatsApp Web. Você não perde nenhuma conversa anterior e continua conversando com seus clientes normalmente.',
  },
  {
    question: 'O dinheiro do sinal Pix cai na minha conta ou na plataforma?',
    answer:
      'Cai direto na sua conta bancária via chave Pix, no mesmo segundo da transferência. O EasyAgenda+ não retém o valor, não cobra comissão sobre o sinal e você não precisa solicitar saque.',
  },
  {
    question: 'Como funciona o teste grátis?',
    answer:
      'Você escolhe no cadastro: 7 dias sem cartão, ou 14 dias com o cartão cadastrado no Asaas. Com cartão, a primeira cobrança só acontece no fim do teste; cancele antes e nada é cobrado. Quem começa sem cartão pode cadastrar depois e ganhar mais 7 dias. O teste é no plano que você escolher (o Salão testa no Equipe).',
  },
  {
    question: 'Minha equipe consegue ver o faturamento total do meu negócio?',
    answer:
      'Não. Cada profissional convidado possui um login restrito com perfil de colaborador. Eles visualizam apenas a própria grade de horários, suas notas técnicas e o extrato de comissão dos atendimentos que realizaram. O acesso da equipe faz parte dos planos Equipe e Salão.',
  },
];

const defaultContactUrl =
  'https://wa.me/5583991347023?text=Ol%C3%A1%2C%20quero%20conhecer%20o%20EasyAgenda';

export const revalidate = 300;

const TITULO_HOME = 'Sistema de agendamento para salão, barbearia e estética | EasyAgenda+';
const DESCRICAO_HOME =
  'Agenda online para negócios de beleza: o cliente agenda pelo link, paga o sinal no Pix e recebe lembrete no WhatsApp. Caixa, comissões e 7 dias grátis sem cartão.';

export const metadata: Metadata = {
  title: TITULO_HOME,
  description: DESCRICAO_HOME,
  keywords: [
    'sistema de agendamento',
    'agenda online para salão',
    'agendamento online barbearia',
    'sistema para clínica de estética',
    'sinal via Pix',
    'lembrete no WhatsApp',
  ],
  // Na raiz, o canonical relativo do layout ('./') vira "/index"; aqui fica explícito.
  alternates: { canonical: '/' },
  openGraph: { title: TITULO_HOME, description: DESCRICAO_HOME, type: 'website', url: '/' },
  twitter: { card: 'summary_large_image', title: TITULO_HOME, description: DESCRICAO_HOME },
};

const jsonLdHome = JSON.stringify(
  dadosEstruturadosHome({
    siteUrl: siteUrl(),
    logoUrl: new URL(easyAgendaLogo.src, siteUrl()).toString(),
    descricao: DESCRICAO_HOME,
    faq: faqItems,
  }),
).replace(/</g, '\\u003c');

export default async function HomePage() {
  const testimonials = await buscarDepoimentosPublicos();

  const contactUrl = process.env.NEXT_PUBLIC_WHATSAPP_CONTACT_URL || defaultContactUrl;

  return (
    <ForcedLight className="min-h-screen bg-bg text-ink">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHome }} />
      <PublicNavbar />

      <main id="main-content">
        {/* 1. Hero */}
        <section id="inicio" className="overflow-hidden border-b border-line bg-surface pb-14 pt-8 sm:pb-16 sm:pt-12 lg:pb-20 lg:pt-14">
          <Hero />
        </section>

        {/* 2. Demonstração WhatsApp */}
        <section className="bg-bg py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Automação humana & sem atrito"
              title="Veja como funciona na prática para o seu cliente"
              subtitle="Menos faltas e menos atrito. O fluxo completo ocorre onde seu cliente já está habituado: no WhatsApp."
            />

            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              <div className="flex justify-center lg:col-span-7">
                <WhatsAppSimulator />
              </div>

              <div className="flex flex-col gap-6 lg:col-span-5">
                <InfoCard
                  icone="back_hand"
                  iconClassName="text-brand"
                  title="Zero perda de tempo digitando no meio do atendimento"
                  description="Você não precisa pausar o secador nem responder mensagens enquanto atende. O robô responde em segundos, consulta sua agenda em tempo real e bloqueia o horário."
                />
                <InfoCard
                  icone="account_balance_wallet"
                  iconClassName="text-whatsapp"
                  title="Sinal direto na sua conta sem intermediários"
                  description="O valor do sinal Pix cai instantaneamente na sua chave cadastrada. Não há taxa retida pelo EasyAgenda+ sobre o valor do sinal nem espera para sacar. O sinal é cobrado no agendamento pelo seu link."
                />
              </div>
            </div>
          </div>
        </section>

        {/* 3. Calculadora de impacto */}
        <section className="border-y border-line bg-surface py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Simulação com os seus números"
              title="Quanto você perde com faltas e clientes que não voltam?"
              subtitle="Coloque seus números e veja o impacto real no seu faturamento mensal."
            />
            <RoiCalculator />
          </div>
        </section>

        {/* 4. Como funciona */}
        <section id="recursos" className="bg-bg py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Configuração rápida"
              title="Do cadastro aos primeiros agendamentos em minutos"
              subtitle="Sem necessidade de suporte técnico, sem treinamentos longos e sem mudar a rotina do seu espaço."
            />

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {[
                {
                  step: 1,
                  title: 'Conecte o WhatsApp com QR code',
                  description: 'Escaneie o QR Code na tela com o seu celular. Sem precisar comprar outro chip nem mudar de número.',
                },
                {
                  step: 2,
                  title: 'Compartilhe seu link',
                  description: 'Coloque o link exclusivo na bio do Instagram, envie no WhatsApp e exiba o QR Code no balcão.',
                },
                {
                  step: 3,
                  title: 'A agenda se enche',
                  description: 'Seus clientes escolhem serviço e horário sozinhos, pagam o sinal e os lembretes saem no piloto automático.',
                },
              ].map((item) => (
                <article key={item.step} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-bg text-xl font-extrabold text-ink">
                    {item.step}
                  </div>
                  <div className="flex flex-col gap-2">
                    <h3 className="text-lg font-bold text-ink">{item.title}</h3>
                    <p className="text-sm text-muted">{item.description}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Recursos por dor */}
        <section className="border-y border-line bg-surface py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Solução prática para o dia a dia"
              title="Criado para resolver cada gargalo da sua rotina"
              subtitle="Construído a partir das dores reais de quem trabalha com horário marcado e lida com público diariamente."
            />

            <div className="flex flex-col gap-6">
              {painPoints.map((pain) => (
                <article
                  key={pain.title}
                  className="grid grid-cols-1 items-center gap-6 rounded-card border border-line bg-bg p-6 sm:p-8 lg:grid-cols-12"
                >
                  <div className="flex flex-col gap-3 lg:col-span-6">
                    <div className="flex items-center gap-2 text-sm font-bold text-brand-text">
                      <Icon name={pain.icone} size={20} />
                      <span>{pain.tag}</span>
                    </div>
                    <h3 className="text-lg font-bold text-ink sm:text-xl">{pain.title}</h3>
                    <p className="text-sm text-muted sm:text-base">{pain.description}</p>
                  </div>
                  <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-sm sm:p-5 lg:col-span-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 text-sm font-bold text-ink">{pain.panelLabel}</span>
                      {pain.panelBadge && (
                        <span className="shrink-0 whitespace-nowrap rounded bg-surface-2 px-2 py-0.5 text-xs font-semibold tabular-nums text-ink">
                          {pain.panelBadge}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 rounded-xl border border-line bg-bg p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-sm font-bold text-ink">{pain.panelRow.title}</span>
                        {pain.panelRow.subtitle && (
                          <span className="text-xs text-muted">{pain.panelRow.subtitle}</span>
                        )}
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-sm font-bold tabular-nums text-ink">{pain.panelRow.value}</span>
                    </div>
                    {pain.panelFoot && (
                      <div className={['flex items-center gap-2', pain.panelFoot.tone].join(' ')}>
                        <Icon name={pain.panelFoot.icone} size={16} />
                        <span className="text-xs font-semibold">{pain.panelFoot.text}</span>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Antes e depois */}
        <section className="bg-bg py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Transformação real"
              title="Compare a sua rotina"
              subtitle="Veja a diferença prática entre conduzir o negócio de forma manual versus ter um ecossistema inteligente."
            />

            <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
              <div className="flex flex-col gap-5 rounded-card border border-line bg-surface-2 p-6 sm:p-8">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-line text-muted">
                    <Icon name="edit_note" size={20} />
                  </div>
                  <h3 className="text-lg font-bold text-ink">Caderno + direct do Instagram</h3>
                </div>
                <div className="flex flex-col gap-3">
                  {beforeItems.map((item) => (
                    <div key={item} className="flex items-start gap-3">
                      <Icon name="close" size={20} className="mt-0.5 shrink-0 text-muted" />
                      <p className="text-sm text-muted">{item}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-5 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-bg text-brand">
                    <Icon name="verified_user" size={20} />
                  </div>
                  <h3 className="text-lg font-bold text-ink">Com o EasyAgenda+</h3>
                </div>
                <div className="flex flex-col gap-3">
                  {afterItems.map((item) => (
                    <div key={item} className="flex items-start gap-3">
                      <Icon name="check_circle" size={20} className="mt-0.5 shrink-0 text-whatsapp" />
                      <p className="text-sm text-ink">{item}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Planos */}
        <section id="planos" className="border-y border-line bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <PricingPlansSection
              title="Preço pelo tamanho da equipe, não por profissional"
              subtitle="Sem pegadinhas ou cobranças adicionais por colaborador que você contrata para o seu time."
            />
          </div>
        </section>

        {/* 8. Depoimentos (só aparece com depoimentos reais suficientes) */}
        {testimonials.length >= MIN_DEPOIMENTOS_NA_LANDING && (
        <section className="bg-bg py-16 sm:py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Casos práticos"
              title="Quem usa todos os dias recomenda"
              subtitle="Profissionais e estúdios que recuperaram horas de descanso e organizaram suas finanças."
            />

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {testimonials.map((testimonial) => (
                <article
                  key={`${testimonial.business}-${testimonial.name}`}
                  className="flex flex-col justify-between gap-6 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8"
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-1.5 text-brand" aria-label={`Nota ${testimonial.rating} de 5`}>
                      {Array.from({ length: testimonial.rating }).map((_, index) => (
                        <Icon key={index} name="star" size={18} filled />
                      ))}
                    </div>
                    <p className="text-[15px] italic leading-relaxed text-ink">&ldquo;{testimonial.quote}&rdquo;</p>
                  </div>
                  <div className="flex items-center gap-3 border-t border-line pt-4">
                    {testimonial.logoUrl ? (
                      <Image
                        src={testimonial.logoUrl}
                        alt={testimonial.business}
                        width={40}
                        height={40}
                        unoptimized
                        className="h-10 w-10 shrink-0 rounded-full object-contain"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-sm font-bold text-brand-text"
                      >
                        {testimonial.name.slice(0, 1)}
                      </span>
                    )}
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-bold text-ink">{testimonial.name}</span>
                      <span className="text-xs text-muted">
                        {testimonial.business} · {testimonial.city}
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
        )}

        {/* 9. FAQ */}
        <section className="border-y border-line bg-surface py-16 sm:py-20">
          <div className="mx-auto flex max-w-4xl flex-col gap-10 px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow="Transparência"
              title="Dúvidas frequentes"
              subtitle="Respostas diretas sobre como a plataforma funciona no seu dia a dia."
            />

            <div className="flex flex-col gap-4">
              {faqItems.map((item) => (
                <details key={item.question} className="group overflow-hidden rounded-card border border-line bg-bg">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-6 text-left">
                    <span className="text-base font-bold text-ink">{item.question}</span>
                    <svg
                      className="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </summary>
                  <p className="px-6 pb-6 text-sm text-muted">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 10. CTA final */}
        <section id="contato" className="bg-bg py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col items-center justify-between gap-8 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-10 lg:flex-row lg:p-14">
              <div className="flex max-w-xl flex-col gap-3 text-center lg:text-left">
                <h2 className="text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-[32px]">
                  Sua cadeira ocupada e seu tempo de volta.
                </h2>
                <p className="text-base text-muted">
                  Pare de perder dinheiro com faltas e de passar o domingo respondendo mensagens.
                </p>
              </div>
              <div className="flex w-full shrink-0 flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
                <Link
                  href="/cadastro"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-2xl bg-brand px-8 py-4 text-center text-sm font-bold text-on-brand shadow-md transition-opacity hover:opacity-90"
                >
                  Começar teste grátis
                </Link>
                <a
                  href={contactUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-2xl border border-line px-8 py-4 text-center text-sm font-bold text-ink transition-colors hover:border-ink/40"
                >
                  Falar no WhatsApp
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </ForcedLight>
  );
}

function InfoCard({
  icone,
  iconClassName,
  title,
  description,
}: {
  icone: string;
  iconClassName: string;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8">
      <div className={['flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2', iconClassName].join(' ')}>
        <Icon name={icone} size={24} />
      </div>
      <h3 className="text-lg font-bold text-ink">{title}</h3>
      <p className="text-sm text-muted">{description}</p>
    </div>
  );
}
