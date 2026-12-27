'use client';

/**
 * Pop-up "Conectar WhatsApp": abre já carregando ao clicar em Conectar e oferece os dois
 * jeitos de vincular o aparelho, o QR code e o código digitado no celular
 * ("Conectar com número de telefone"). O estado do QR (preparando, erro) vem do painel,
 * que dispara a conexão; o do código fica aqui.
 */

import { useState } from 'react';
import Image from 'next/image';
import { Button, Icon, Input, Modal } from '@/components/ui';
import { cn } from '@/lib/cn';

export interface ResultadoConexao {
  ok: boolean;
  pairingCode?: string | null;
  erro?: string;
}

type Metodo = 'qr' | 'codigo';

interface ModalConexaoProps {
  isOpen: boolean;
  onClose: () => void;
  qrCode: string | null;
  /** A conexão pelo QR foi pedida e ainda não respondeu. */
  qrPreparando: boolean;
  qrErro: string | null;
  /** A sessão está em pareamento: o QR pode chegar a qualquer momento. */
  pareando: boolean;
  /** Aviso no topo, por exemplo quando o Reconectar não trouxe a sessão de volta. */
  aviso?: string | null;
  onGerarQr: () => void;
  onGerarCodigo: (numero: string) => Promise<ResultadoConexao | void>;
}

/** "ABCD1234" vira "ABCD-1234", como o WhatsApp mostra. */
export const formatarCodigo = (codigo: string) => {
  const limpo = codigo.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return limpo.length === 8 ? `${limpo.slice(0, 4)}-${limpo.slice(4)}` : codigo.toUpperCase();
};

const digitos = (valor: string) => valor.replace(/\D/g, '');

function Carregando({ texto }: { texto: string }) {
  return (
    <div role="status" className="flex h-full w-full flex-col items-center justify-center gap-3 text-center">
      <span className="h-10 w-10 rounded-full border-4 border-whatsapp/25 border-t-whatsapp motion-safe:animate-spin" aria-hidden="true" />
      <span className="text-[13px] font-semibold text-muted">{texto}</span>
    </div>
  );
}

export function ModalConexao({
  isOpen, onClose, qrCode, qrPreparando, qrErro, pareando, aviso, onGerarQr, onGerarCodigo,
}: ModalConexaoProps) {
  const [metodo, setMetodo] = useState<Metodo>('qr');
  const [numero, setNumero] = useState('');
  const [numeroInvalido, setNumeroInvalido] = useState(false);
  const [gerandoCodigo, setGerandoCodigo] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [codigoErro, setCodigoErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const gerarCodigo = async () => {
    const n = digitos(numero);
    if (n.length < 10 || n.length > 15) {
      setNumeroInvalido(true);
      return;
    }
    setNumeroInvalido(false);
    setCodigoErro(null);
    setCodigo(null);
    setCopiado(false);
    setGerandoCodigo(true);
    try {
      const r = await onGerarCodigo(n);
      if (r && r.ok && r.pairingCode) setCodigo(r.pairingCode);
      else setCodigoErro(r?.erro ?? 'Não foi possível gerar o código. Tente de novo ou use o QR code.');
    } finally {
      setGerandoCodigo(false);
    }
  };

  const copiar = async () => {
    if (!codigo) return;
    try {
      await navigator.clipboard.writeText(codigo.replace(/[^A-Za-z0-9]/g, ''));
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  };

  const conteudoQr = (() => {
    if (qrErro) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-center">
          <Icon name="error" size={32} className="text-danger" />
          <span className="text-[13px] text-ink">{qrErro}</span>
          <Button variant="secondary" size="sm" onClick={onGerarQr}>Tentar de novo</Button>
        </div>
      );
    }
    if (qrPreparando) return <Carregando texto="Preparando a conexão..." />;
    if (qrCode) {
      return (
        <Image
          src={qrCode}
          alt="QR code do WhatsApp"
          width={176}
          height={176}
          unoptimized
          className="h-full w-full"
          style={{ imageRendering: 'pixelated' }}
        />
      );
    }
    if (pareando) return <Carregando texto="Gerando o QR code..." />;
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-center">
        <Icon name="qr_code_2" size={40} className="text-muted" />
        <Button variant="whatsapp" size="sm" onClick={onGerarQr}>Gerar QR code</Button>
      </div>
    );
  })();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Conectar WhatsApp"
      icon="qr_code_scanner"
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}
    >
      <div className="flex flex-col gap-4">
        {aviso && (
          <p className="flex items-start gap-2 rounded-card bg-warning/12 p-3 text-[13px] text-ink">
            <Icon name="info" size={18} className="shrink-0 text-warning-text" />
            {aviso}
          </p>
        )}

        <div role="tablist" aria-label="Como conectar" className="grid grid-cols-2 gap-1 rounded-full bg-surface-2 p-1">
          {([['qr', 'QR code', 'qr_code_2'], ['codigo', 'Código no celular', 'dialpad']] as const).map(([id, rotulo, icone]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={metodo === id}
              onClick={() => setMetodo(id)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand',
                metodo === id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
              )}
            >
              <Icon name={icone} size={18} />
              {rotulo}
            </button>
          ))}
        </div>

        {metodo === 'qr' ? (
          <div className="flex flex-col items-center gap-2 rounded-card bg-surface-2/50 p-4 text-center">
            <div className="flex h-48 w-48 items-center justify-center rounded-lg bg-surface p-2 shadow-sm qr-surface">
              {conteudoQr}
            </div>
            <span className="text-[13px] font-bold text-ink">Escaneie o QR code no app do WhatsApp</span>
            <span className="text-sm text-muted">Abra o WhatsApp &gt; Aparelhos conectados &gt; Conectar um aparelho e aponte para a tela.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-card bg-surface-2/50 p-4">
            <label htmlFor="numero-pareamento" className="text-[13px] font-bold text-ink">
              Número do WhatsApp do negócio
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="numero-pareamento"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="(83) 98120-4000"
                value={numero}
                invalid={numeroInvalido}
                aria-describedby={numeroInvalido ? 'numero-pareamento-erro' : undefined}
                onChange={(e) => { setNumero(e.target.value); setNumeroInvalido(false); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void gerarCodigo(); } }}
                className="flex-1"
              />
              <Button variant="whatsapp" onClick={() => void gerarCodigo()} loading={gerandoCodigo}>
                {codigo ? 'Gerar outro código' : 'Gerar código'}
              </Button>
            </div>
            {numeroInvalido && (
              <span id="numero-pareamento-erro" className="text-[13px] text-danger">Informe o número com DDD.</span>
            )}

            {gerandoCodigo && (
              <div className="h-24"><Carregando texto="Gerando o código..." /></div>
            )}

            {!gerandoCodigo && codigoErro && (
              <p className="flex items-start gap-2 text-[13px] text-danger">
                <Icon name="error" size={18} className="shrink-0" />
                {codigoErro}
              </p>
            )}

            {!gerandoCodigo && codigo && (
              <div className="flex flex-col items-center gap-2 rounded-lg bg-surface p-4 text-center">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Seu código</span>
                <span className="font-mono text-[32px] font-bold tracking-[0.2em] text-ink" aria-label={`Código ${formatarCodigo(codigo)}`}>
                  {formatarCodigo(codigo)}
                </span>
                <Button variant="ghost" size="sm" onClick={() => void copiar()}>
                  <Icon name={copiado ? 'check' : 'content_copy'} size={16} />
                  {copiado ? 'Copiado' : 'Copiar código'}
                </Button>
              </div>
            )}

            <span className="text-sm text-muted">
              No celular do negócio, abra o WhatsApp &gt; Aparelhos conectados &gt; Conectar um aparelho &gt;
              {' '}Conectar com número de telefone, e digite o código.
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
}
