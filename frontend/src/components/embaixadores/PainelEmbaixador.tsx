import { useId, type ReactNode } from 'react';
import { Banner, Card, buttonVariants } from '@/components/ui';
import { textosDoKit } from '@/lib/kitEmbaixador';
import type { PainelEmbaixador as Painel } from '@/types/embaixadores';
import { BotaoCopiar } from './BotaoCopiar';
import { KitDivulgacao } from './KitDivulgacao';
import { ProgressoCortesia } from './ProgressoCortesia';

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card className="flex h-full flex-col gap-4">
        <h2 id={id} className="text-lg font-bold text-ink">{titulo}</h2>
        {children}
      </Card>
    </section>
  );
}

function LinkECodigo({ link, codigo, mensagem }: { link: string; codigo: string; mensagem: string }) {
  return (
    <Bloco titulo="Seu link e seu código">
      <dl className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <dt className="text-xs text-muted">Link</dt>
          <dd className="select-all break-all font-semibold text-ink">{link}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Código</dt>
          <dd className="select-all font-semibold text-ink">{codigo}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-start gap-2">
        <BotaoCopiar texto={link} rotulo="Copiar link" />
        <a
          href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ size: 'sm', variant: 'whatsapp' })}
        >
          Enviar no WhatsApp
        </a>
      </div>
    </Bloco>
  );
}

/** Painel de quem é embaixador. Só totais: a Política de Privacidade não deixa mostrar quem foi indicado. */
export function PainelEmbaixador({ painel: p }: { painel: Painel }) {
  // Pausada, a API não manda link nem código: sem eles não há o que divulgar.
  const ativo = p.status === 'aprovado' && p.link && p.apelido ? { link: p.link, codigo: p.apelido } : null;
  const textos = ativo ? textosDoKit({ ...ativo, desconto: p.descontoPercentual }) : [];

  return (
    <div className="flex flex-col gap-6">
      {ativo ? (
        <LinkECodigo {...ativo} mensagem={textos[0].texto} />
      ) : (
        <Banner tone="warning" variant="inline">
          Sua participação está pausada: o link não conta novas indicações. Fale com o suporte para retomar.
        </Banner>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Bloco titulo="Sua cortesia">
          <ProgressoCortesia ativos={p.ativos} meta={p.meta} gratuidade={p.gratuidade} />
        </Bloco>
        <Bloco titulo="Resultados desde o início">
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-muted">Cadastros</dt>
              <dd className="text-3xl font-bold text-ink">{p.cadastros}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Pagantes</dt>
              <dd className="text-3xl font-bold text-ink">{p.pagantes}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted">Por privacidade, mostramos só os totais, sem dizer quais negócios entraram.</p>
        </Bloco>
      </div>

      {ativo ? (
        <>
          <Bloco titulo="Como conta">
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-muted">
              <li>Conta quem se cadastra em até 60 dias depois de abrir o seu link, ou digita o seu código no cadastro.</li>
              <li>{`Quem você indica ganha ${p.descontoPercentual}% de desconto na primeira mensalidade dos planos Solo e Equipe.`}</li>
              <li>Pagante é quem já pagou a primeira mensalidade. Ativo é o pagante com a assinatura em dia hoje.</li>
              <li>{`Com ${p.meta} ativos, você não paga a mensalidade do seu plano de cortesia. Se faltar algum, você tem ${p.diasTolerancia} dias para repor.`}</li>
              <li>Indicar o próprio negócio não conta.</li>
            </ul>
          </Bloco>
          <Bloco titulo="Material de divulgação">
            <KitDivulgacao textos={textos} />
          </Bloco>
        </>
      ) : null}
    </div>
  );
}
