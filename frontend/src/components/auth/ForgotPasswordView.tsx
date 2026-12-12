'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { getApiErrorMessage } from '@/utils/handleApiError';
import { Banner, Button, Card, Field, Input } from '@/components/ui';

// A resposta é a mesma exista ou não a conta: a tela não revela quais e-mails têm cadastro.
export function ForgotPasswordView() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setStatus('error');
      setMessage('Informe seu e-mail.');
      return;
    }

    setLoading(true);
    setStatus('idle');
    setMessage('');

    try {
      await api.post('/auth/esqueci-senha', { email: normalizedEmail });
      setStatus('success');
      setMessage('Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha. Confira sua caixa de entrada.');
    } catch (error) {
      setStatus('error');
      setMessage(getApiErrorMessage(error, 'Não foi possível enviar o link de redefinição agora. Tente novamente.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-theme flex min-h-screen items-center px-4 py-10">
      <Card className="mx-auto w-full max-w-xl">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-text">EasyAgenda+</p>
        <h1 className="mt-3 text-2xl font-bold text-ink">Esqueceu a senha?</h1>
        <p className="mt-4 text-sm text-muted">
          Informe o e-mail da sua conta para receber o link de redefinição.
        </p>

        {/* method="post": mesma proteção do login — sem isso, um clique antes do React
            hidratar cai no submit nativo do HTML (GET para a própria URL). */}
        <form onSubmit={handleSubmit} method="post" className="mt-6 space-y-4">
          <Field id="forgot-password-email" label="E-mail">
            <Input
              id="forgot-password-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Digite seu e-mail"
              required
            />
          </Field>

          {message ? (
            <Banner tone={status === 'success' ? 'success' : 'danger'} variant="inline">
              {message}
            </Banner>
          ) : null}

          <Button type="submit" fullWidth loading={loading}>
            {loading ? 'Enviando...' : 'Enviar link de redefinição'}
          </Button>
        </form>

        <div className="mt-6 text-sm">
          <Link href="/login" className="text-muted hover:text-ink">
            Voltar para o login
          </Link>
        </div>
      </Card>
    </div>
  );
}
