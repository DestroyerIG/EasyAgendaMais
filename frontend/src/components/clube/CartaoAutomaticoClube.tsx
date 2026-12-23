'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/components/Toast';
import { getApiErrorMessage } from '@/utils/handleApiError';
import { type ConfiguracaoClube, clubeApi } from '@/lib/clube';
import { Switch } from '@/components/ui';

// Chave do salão: cobrar o clube no cartão com renovação automática, pelo Mercado Pago conectado em Recebimentos.
// Desligar não mexe em quem já assina no cartão: só deixa de oferecer o cartão nas adesões novas.

export function CartaoAutomaticoClube() {
  const { showToast } = useToast();
  const [cfg, setCfg] = useState<ConfiguracaoClube | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const c = await clubeApi.configuracao();
        if (ativo) setCfg(c);
      } catch {
        // Sem a configuração, a chave não aparece; o resto da tela segue.
      }
    })();
    return () => { ativo = false; };
  }, []);

  if (!cfg) return null;

  if (!cfg.mercadoPagoConectado && !cfg.cartaoAutomatico) {
    return (
      <p className="rounded-control border border-line bg-surface-2 p-4 text-[13px] text-muted">
        Quer cobrar o clube no cartão, com renovação automática?{' '}
        <Link href="/configuracoes/recebimentos" className="font-semibold text-brand-text underline">
          Conecte o Mercado Pago em Recebimentos
        </Link>
        .
      </p>
    );
  }

  const mudar = async (ligar: boolean) => {
    setSalvando(true);
    try {
      setCfg(await clubeApi.salvarConfiguracao({ cartaoAutomatico: ligar }));
      showToast(ligar ? 'Cartão com renovação automática ligado.' : 'Cartão desligado para novas adesões.', 'success');
    } catch (e) {
      showToast(getApiErrorMessage(e, 'Não foi possível salvar.'), 'error');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Switch
      checked={cfg.cartaoAutomatico}
      onCheckedChange={mudar}
      disabled={salvando}
      label="Cobrar no cartão com renovação automática"
      description="Na adesão, a cliente escolhe: Pix todo mês ou cartão, que renova sozinho pelo seu Mercado Pago."
    />
  );
}
