'use client';

import Link from 'next/link';
import { useEffect, useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { getApiErrorCode, getApiErrorMessage } from '@/utils/handleApiError';
import { Banner, Button, Card, Field, PasswordInput } from '@/components/ui';

type Status = 'loading' | 'ready' | 'success' | 'error';
const MIN_PASSWORD_LENGTH = 8;
const LINK_INVALIDO = 'O link de redefinição é inválido ou expirou. Solicite um novo.';

export function ResetPasswordView() {
  const router = useRouter();

  const [status, setStatus] = useState<Status>('loading');
  const [message, setMessage] = useState('Validando link de redefinição...');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // O código do e-mail sai da barra de endereço (histórico, prints) e fica só na memória da tela.
  useEffect(() => {
    const lido = new URLSearchParams(window.location.search).get('codigo')?.trim() || null;
    window.history.replaceState({}, document.title, window.location.pathname);
    if (!lido) {
      setStatus('error');
      setMessage(LINK_INVALIDO);
      return;
    }
    setCodigo(lido);
    setStatus('ready');
    setMessage('Defina sua nova senha para concluir o processo.');
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!codigo) return;

    if (password.length < MIN_PASSWORD_LENGTH) {
      setErroForm(`A nova senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }

    if (password !== confirmPassword) {
      setErroForm('As senhas não coincidem.');
      return;
    }

    setErroForm(null);
    setSubmitting(true);

    try {
      await api.post('/auth/redefinir-senha', { codigo, senha: password });
      setStatus('success');
      setMessage('Senha redefinida com sucesso. Redirecionando para o login...');
      setTimeout(() => {
        router.replace('/login?reset=1');
      }, 1800);
    } catch (error) {
      if (getApiErrorCode(error) === 'CODIGO_INVALIDO') {
        setStatus('error');
        setMessage(LINK_INVALIDO);
      } else {
        // Senha fraca e afins: o formulário continua na tela.
        setErroForm(getApiErrorMessage(error, 'Não foi possível redefinir sua senha. Tente novamente.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-theme flex min-h-screen items-center px-4 py-10">
      <Card className="mx-auto w-full max-w-xl">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-text">EasyAgenda+</p>
        <h1 className="mt-3 text-2xl font-bold text-ink">Redefinir senha</h1>

        <p className="mt-4 text-sm text-muted">{message}</p>

        {status === 'ready' && (
          // method="post": sem isso, um clique antes do React hidratar cai no submit
          // nativo do HTML (GET para a própria URL), vazando a senha nova na URL.
          <form onSubmit={handleSubmit} method="post" className="mt-6 space-y-4">
            <Field id="new-password" label="Nova senha">
              <PasswordInput
                id="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Digite a nova senha"
                minLength={MIN_PASSWORD_LENGTH}
                required
                toggleLabel="senha"
              />
            </Field>

            <Field id="confirm-password" label="Confirmar nova senha">
              <PasswordInput
                id="confirm-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Repita a nova senha"
                minLength={MIN_PASSWORD_LENGTH}
                required
                toggleLabel="senha"
              />
            </Field>

            {erroForm ? (
              <Banner tone="danger" variant="inline">
                {erroForm}
              </Banner>
            ) : null}

            <Button type="submit" fullWidth loading={submitting}>
              {submitting ? 'Salvando...' : 'Salvar nova senha'}
            </Button>
          </form>
        )}

        {status === 'success' && (
          <Banner tone="success" variant="inline" className="mt-6">
            Senha atualizada com sucesso.
          </Banner>
        )}

        {status === 'error' && (
          <div className="mt-6 space-y-4">
            <Banner tone="warning" variant="inline">
              Não foi possível concluir a redefinição com este link.
            </Banner>

            <Link
              href="/esqueci-senha"
              className="inline-flex rounded-control border border-line px-4 py-2 font-semibold text-brand-text"
            >
              Solicitar novo link
            </Link>
          </div>
        )}

        <div className="mt-7 text-sm">
          <Link href="/login" className="text-muted hover:text-ink">
            Voltar para o login
          </Link>
        </div>
      </Card>
    </div>
  );
}
