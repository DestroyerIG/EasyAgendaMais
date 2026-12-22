'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { Button, Field, Input, Modal } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';
import { formatPhoneInput, normalizePhoneDigits } from '@/components/settings/types';
import { formatCpfCnpj, isValidCpfCnpj, normalizeCpfCnpjDigits } from '@/utils/cpfCnpj';
import { getApiErrorMessage } from '@/utils/handleApiError';

// Contas criadas pelo login antigo com o Google ficaram com o e-mail no lugar dos nomes e sem
// WhatsApp e CPF/CNPJ. Sem esses dados o painel mostra o e-mail e o Pix não sai: a dona completa aqui.

export interface PerfilConta {
  businessName: string;
  ownerName: string;
  whatsapp: string;
  cpfCnpj: string;
  email: string;
}

type Campo = 'businessName' | 'ownerName' | 'whatsapp' | 'cpfCnpj';

const pareceEmail = (valor: string, email: string): boolean => {
  const v = valor.trim().toLowerCase();
  return v.includes('@') || (email !== '' && v === email.trim().toLowerCase());
};

export const faltamDados = (p: PerfilConta): boolean =>
  !p.businessName.trim() ||
  !p.ownerName.trim() ||
  pareceEmail(p.businessName, p.email) ||
  pareceEmail(p.ownerName, p.email) ||
  normalizePhoneDigits(p.whatsapp).length < 10 ||
  !isValidCpfCnpj(normalizeCpfCnpjDigits(p.cpfCnpj));

const comoTexto = (v: unknown): string => (typeof v === 'string' ? v : '');

export function CompletarDados({ aoSalvar = () => window.location.reload() }: { aoSalvar?: () => void }) {
  const { user, refreshMe } = useAuth();
  const { showToast } = useToast();
  const dona = user?.role === 'tenant_admin';
  const [perfil, setPerfil] = useState<PerfilConta | null>(null);
  const [aberto, setAberto] = useState(false);
  const [form, setForm] = useState<Record<Campo, string>>({ businessName: '', ownerName: '', whatsapp: '', cpfCnpj: '' });
  const [erros, setErros] = useState<Partial<Record<Campo, string>>>({});
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!dona) return;
    let vivo = true;
    api
      .get('/business/account-profile')
      .then((resposta) => {
        if (!vivo) return;
        const d = (resposta?.data ?? {}) as Record<string, unknown>;
        const p: PerfilConta = {
          businessName: comoTexto(d.businessName),
          ownerName: comoTexto(d.ownerName),
          whatsapp: comoTexto(d.whatsapp),
          cpfCnpj: comoTexto(d.cpfCnpj),
          email: comoTexto(d.email),
        };
        if (!faltamDados(p)) return;
        setPerfil(p);
        setForm({
          businessName: pareceEmail(p.businessName, p.email) ? '' : p.businessName,
          ownerName: pareceEmail(p.ownerName, p.email) ? '' : p.ownerName,
          whatsapp: formatPhoneInput(p.whatsapp),
          cpfCnpj: formatCpfCnpj(p.cpfCnpj),
        });
        setAberto(true);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [dona]);

  if (!perfil) return null;

  const validar = (): boolean => {
    const e: Partial<Record<Campo, string>> = {};
    if (form.businessName.trim().length < 2) e.businessName = 'Informe o nome do negócio.';
    else if (pareceEmail(form.businessName, perfil.email)) e.businessName = 'Informe o nome do negócio, não o e-mail.';
    if (form.ownerName.trim().length < 2) e.ownerName = 'Informe o seu nome.';
    else if (pareceEmail(form.ownerName, perfil.email)) e.ownerName = 'Informe o seu nome, não o e-mail.';
    if (normalizePhoneDigits(form.whatsapp).length < 10) e.whatsapp = 'Informe um WhatsApp com DDD.';
    if (!isValidCpfCnpj(normalizeCpfCnpjDigits(form.cpfCnpj))) e.cpfCnpj = 'Informe um CPF ou CNPJ válido.';
    setErros(e);
    return Object.keys(e).length === 0;
  };

  const salvar = async () => {
    if (!validar()) return;
    setSalvando(true);
    try {
      await api.put('/business/account-profile', {
        businessName: form.businessName.trim(),
        ownerName: form.ownerName.trim(),
        whatsapp: normalizePhoneDigits(form.whatsapp),
        cpfCnpj: normalizeCpfCnpjDigits(form.cpfCnpj),
        email: perfil.email,
      });
      await refreshMe().catch(() => null);
      setAberto(false);
      showToast('Dados salvos. Obrigado!', 'success');
      aoSalvar();
    } catch (error: unknown) {
      showToast(getApiErrorMessage(error, 'Não foi possível salvar seus dados agora.'), 'error');
    } finally {
      setSalvando(false);
    }
  };

  const mudar = (campo: Campo, valor: string) => {
    const formatado = campo === 'whatsapp' ? formatPhoneInput(valor) : campo === 'cpfCnpj' ? formatCpfCnpj(valor) : valor;
    setForm((atual) => ({ ...atual, [campo]: formatado }));
  };

  const campos: Array<{ campo: Campo; rotulo: string; modo?: 'numeric' | 'tel' }> = [
    { campo: 'businessName', rotulo: 'Nome do negócio' },
    { campo: 'ownerName', rotulo: 'Seu nome' },
    { campo: 'whatsapp', rotulo: 'WhatsApp', modo: 'tel' },
    { campo: 'cpfCnpj', rotulo: 'CPF ou CNPJ', modo: 'numeric' },
  ];

  // Sem fechar: estes dados aparecem no painel e são exigidos para gerar o Pix.
  return (
    <Modal isOpen={aberto} onClose={() => undefined} title="Complete seus dados" headerless>
      <div className="flex flex-col gap-4 overflow-y-auto px-5 py-5">
        <div>
          <p className="text-lg font-bold text-ink">Complete seus dados</p>
          <p className="mt-1 text-[15px] text-muted">
            Seu cadastro ficou incompleto. Com esses dados, o painel mostra o seu nome e o pagamento no Pix funciona.
          </p>
        </div>
        {campos.map(({ campo, rotulo, modo }) => (
          <Field key={campo} id={`completar-${campo}`} label={rotulo} error={erros[campo]} required>
            <Input
              id={`completar-${campo}`}
              value={form[campo]}
              inputMode={modo}
              autoComplete="off"
              onChange={(e) => mudar(campo, e.target.value)}
            />
          </Field>
        ))}
        <Button type="button" onClick={() => void salvar()} disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar e continuar'}
        </Button>
      </div>
    </Modal>
  );
}
