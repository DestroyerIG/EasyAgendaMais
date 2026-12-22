import Link from 'next/link';
import { PublicNavbar } from '@/components/marketing/PublicNavbar';
import { PublicFooter } from '@/components/marketing/PublicFooter';
import { ForcedLight } from '@/components/theme/ForcedLight';

export const metadata = {
  title: 'Termos de Uso - EasyAgenda+',
  description: 'Termos e condições de uso da plataforma EasyAgenda+.',
};

const LAST_UPDATE = '22 de dezembro de 2026';

const sections = [
  {
    title: '1. Aceitação dos termos',
    paragraphs: [
      'Ao criar uma conta, acessar ou utilizar a plataforma EasyAgenda+ ("plataforma", "serviço"), você concorda integralmente com estes Termos de Uso. Caso não concorde com qualquer condição, não utilize o serviço.',
      'Estes termos se aplicam a todos os usuários, incluindo proprietários de negócios, equipe e clientes finais que interajam com os recursos da plataforma.',
    ],
  },
  {
    title: '2. Descrição do serviço',
    paragraphs: [
      'O EasyAgenda+ é uma plataforma de gestão para negócios de beleza e bem-estar que oferece agendamento online, cadastro de clientes, controle financeiro, gestão de equipe, notificações automáticas e recursos relacionados.',
      'O serviço é fornecido no modelo de assinatura (SaaS) e pode ser ajustado, ampliado ou descontinuado a qualquer momento, mediante comunicação prévia quando aplicável.',
    ],
  },
  {
    title: '3. Cadastro e conta',
    paragraphs: [
      'Para utilizar o serviço, é necessário fornecer informações verdadeiras, completas e atualizadas. Você é responsável por manter a confidencialidade das credenciais de acesso e por todas as atividades realizadas em sua conta.',
      'Notifique-nos imediatamente em caso de uso não autorizado ou suspeita de violação de segurança da sua conta.',
    ],
  },
  {
    title: '4. Planos, pagamento e período de teste',
    paragraphs: [
      'Os planos, preços e condições estão descritos na página de planos. Na primeira assinatura, determinados planos podem incluir período de teste gratuito, conforme indicado no momento da contratação.',
      'Os pagamentos são processados por provedores terceiros (Asaas, no cartão e no Pix). A não confirmação ou o cancelamento do pagamento pode resultar na suspensão do acesso aos recursos.',
    ],
  },
  {
    title: '5. Cancelamento e reembolso',
    paragraphs: [
      'Você pode cancelar a assinatura quando quiser, em "Plano e cobrança", no painel. O cancelamento impede as próximas cobranças, e o acesso continua até o fim do período já pago. Se você cancelar durante o período de teste, nada é cobrado.',
      'Se você desistir em até 7 dias corridos do primeiro pagamento da assinatura, devolvemos o valor integral, sem necessidade de justificativa. Com a devolução, o acesso aos recursos pagos é encerrado.',
      'Depois desse prazo, e nas renovações mensais, não há reembolso total ou proporcional do período já pago, mesmo que a plataforma não tenha sido utilizada, salvo quando a lei exigir.',
      'No plano anual, o pagamento é único e libera 12 meses de acesso. Ele não renova sozinho. Você pode desistir em até 7 dias corridos do pagamento, na compra e em cada renovação anual, com devolução integral. Depois desse prazo, não há devolução proporcional, salvo quando a lei exigir, e o acesso continua até o fim do período pago.',
      'Pagamentos em duplicidade ou cobrados por engano são devolvidos a qualquer momento, e a conta continua ativa com o pagamento que permanecer válido.',
      'Para pedir o reembolso, escreva para contato@easyconnectcg.com.br a partir do e-mail cadastrado na conta, informando a data e o valor do pagamento. A devolução é feita pelo mesmo meio de pagamento; no cartão, o prazo para o valor aparecer na fatura depende da administradora.',
      'Esta seção trata da assinatura do EasyAgenda+. Pagamentos feitos por clientes finais aos estabelecimentos, como sinal, serviços, pacotes e clube, seguem as regras de cada estabelecimento, a quem o reembolso deve ser solicitado.',
    ],
  },
  {
    title: '6. Responsabilidades do usuário',
    paragraphs: [
      'Você se compromete a utilizar a plataforma de forma lícita, sem violar direitos de terceiros, e a não inserir conteúdo ilegal, ofensivo ou que infrinja a legislação vigente.',
      'O usuário é o único responsável pelos dados que cadastra, incluindo informações de clientes, e por obter as autorizações necessárias para o tratamento desses dados.',
    ],
  },
  {
    title: '7. Disponibilidade e suporte',
    paragraphs: [
      'Empenhamo-nos para manter a plataforma disponível de forma contínua, mas não garantimos operação ininterrupta ou livre de erros. Manutenções programadas e eventuais indisponibilidades podem ocorrer.',
      'O suporte é prestado pelos canais oficiais informados na plataforma, em horário comercial.',
    ],
  },
  {
    title: '8. Propriedade intelectual',
    paragraphs: [
      'Todo o conteúdo, marca, software e elementos da plataforma pertencem ao EasyAgenda+ e à EasyConnect, sendo protegidos pela legislação aplicável. É vedada a reprodução, distribuição ou modificação sem autorização expressa.',
    ],
  },
  {
    title: '9. Limitação de responsabilidade',
    paragraphs: [
      'Na máxima extensão permitida pela lei, o EasyAgenda+ não se responsabiliza por danos indiretos, lucros cessantes ou perdas decorrentes do uso ou da impossibilidade de uso da plataforma.',
    ],
  },
  {
    title: '10. Rescisão',
    paragraphs: [
      'Você pode encerrar sua conta a qualquer momento. Podemos suspender ou encerrar o acesso em caso de violação destes termos, fraude ou inadimplência, observada a legislação aplicável.',
    ],
  },
  {
    title: '11. Alterações dos termos',
    paragraphs: [
      'Estes termos podem ser atualizados periodicamente. A versão vigente estará sempre disponível nesta página, com a data da última atualização. O uso continuado após alterações representa concordância com a nova versão.',
    ],
  },
  {
    title: '12. Contato',
    paragraphs: [
      'Dúvidas sobre estes Termos de Uso podem ser encaminhadas para contato@easyconnectcg.com.br.',
    ],
  },
];

export default function TermosPage() {
  return (
    <ForcedLight className="min-h-screen bg-bg text-ink">
      <PublicNavbar />

      <main id="main-content" className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-text">Documentos legais</p>
        <h1 className="mt-3 text-3xl font-black sm:text-4xl">Termos de Uso</h1>
        <p className="mt-3 text-sm text-muted">Última atualização: {LAST_UPDATE}</p>

        <div className="mt-10 space-y-10">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-xl font-bold text-ink">{section.title}</h2>
              <div className="mt-3 space-y-3 text-muted">
                {section.paragraphs.map((paragraph, index) => (
                  <p key={index} className="leading-relaxed">{paragraph}</p>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-12 border-t border-line pt-6 text-sm text-muted">
          Consulte também a nossa{' '}
          <Link href="/privacidade" className="font-semibold text-brand-text hover:underline">Política de Privacidade</Link>.
        </div>
      </main>

      <PublicFooter />
    </ForcedLight>
  );
}
