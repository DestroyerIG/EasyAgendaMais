'use client';

/** Aviso da última importação por planilha, com "Desfazer" enquanto ainda dá (7 dias). */

import { useEffect, useState } from 'react';
import { Banner, Button, Modal } from '@/components/ui';
import { type UltimaImportacao as Ultima, desfazerImportacao, ultimaImportacao } from '@/lib/importacaoClientes';
import { getApiErrorMessage } from '@/utils/handleApiError';

interface Props { versao: number; onDesfez: () => void }

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

export function UltimaImportacao({ versao, onDesfez }: Props) {
  const [ultima, setUltima] = useState<Ultima | null>(null);
  const [carregada, setCarregada] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [desfazendo, setDesfazendo] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    ultimaImportacao()
      .then((u) => { if (vivo) setUltima(u); })
      .catch(() => { if (vivo) setUltima(null); })
      .finally(() => { if (vivo) setCarregada(true); });
    return () => { vivo = false; };
  }, [versao]);

  const desfazer = async () => {
    if (!ultima) return;
    setDesfazendo(true);
    setErro(null);
    try {
      const r = await desfazerImportacao(ultima.id);
      setMensagem(
        `${r.removidas} ${r.removidas === 1 ? 'cliente removida' : 'clientes removidas'}.`
        + (r.ficaram ? ` ${r.ficaram} ${r.ficaram === 1 ? 'ficou' : 'ficaram'} porque já têm agendamento ou mensagem.` : ''),
      );
      setConfirmando(false);
      onDesfez();
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não foi possível desfazer a importação.'));
    } finally {
      setDesfazendo(false);
    }
  };

  return (
    <div data-testid={carregada ? 'ultima-importacao-carregada' : undefined}>
      {mensagem && <Banner tone="success" variant="inline">{mensagem}</Banner>}
      {!mensagem && ultima?.podeDesfazer && (
        <Banner
          tone="info"
          variant="inline"
          action={<Button size="sm" variant="secondary" onClick={() => setConfirmando(true)}>Desfazer esta importação</Button>}
        >
          {`Última importação: ${ultima.arquivo}, em ${dataCurta(ultima.criadaEm)} (${ultima.cadastradas} ${ultima.cadastradas === 1 ? 'cliente cadastrada' : 'clientes cadastradas'}).`}
        </Banner>
      )}
      {confirmando && ultima && (
        <Modal
          isOpen
          onClose={() => setConfirmando(false)}
          title="Desfazer a importação?"
          icon="undo"
          size="sm"
          footer={(
            <>
              <Button variant="secondary" onClick={() => setConfirmando(false)}>Voltar</Button>
              <Button variant="danger" onClick={desfazer} loading={desfazendo}>Desfazer</Button>
            </>
          )}
        >
          <div className="space-y-3 text-[14px]">
            <p>
              Saem as clientes criadas por esta importação que ainda não têm agendamento, comanda, clube nem mensagem.
              As outras ficam. Os campos completados em clientes que já existiam continuam como estão.
            </p>
            {erro && <p role="alert" className="text-danger">{erro}</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}
