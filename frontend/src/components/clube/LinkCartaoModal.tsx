'use client';

import { useState } from 'react';
import { getApiErrorMessage } from '@/utils/handleApiError';
import { type Contrato, clubeApi } from '@/lib/clube';
import { Button, Field, Input, Modal } from '@/components/ui';

// A dona manda à assinante o link para cadastrar o cartão no Mercado Pago. A cobrança passa ao cartão
// quando a cliente autoriza; o cartão cobra sempre no dia do vencimento (mês pago ou em atraso: no próximo).

interface Props { contrato: Contrato; onClose: () => void; onEnviado: (r: { checkoutUrl: string; enviada: boolean }) => void }

export function LinkCartaoModal({ contrato, onClose, onEnviado }: Props) {
  const [email, setEmail] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const enviar = async () => {
    if (!email.trim()) {
      setErro('Informe o e-mail da cliente');
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      onEnviado(await clubeApi.linkCartao(contrato.id, email.trim()));
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não foi possível enviar o link do cartão.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Enviar link do cartão"
      description={`${contrato.cliente.nome} · ${contrato.oferta.nome}`}
      icon="credit_card"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Voltar</Button>
          <Button onClick={enviar} loading={enviando}>Enviar pelo WhatsApp</Button>
        </>
      )}
    >
      <div className="space-y-4 text-[14px]">
        <p className="text-muted">
          A cliente cadastra o cartão na página do Mercado Pago e passa a pagar o clube sozinha, todo mês.
          {contrato.status === 'em_atraso'
            ? ' O mês em atraso continua no Pix; o cartão começa no próximo vencimento.'
            : contrato.cobrancaPendente
              ? ' A primeira cobrança no cartão é a deste mês, no dia do vencimento.'
              : ' Como o mês já está pago, o cartão começa no próximo.'}
        </p>
        <Field id="email-link-cartao" label="E-mail da cliente" hint="Ela precisa usar o mesmo e-mail na página do Mercado Pago.">
          <Input id="email-link-cartao" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {erro && <p role="alert" className="text-danger">{erro}</p>}
      </div>
    </Modal>
  );
}
