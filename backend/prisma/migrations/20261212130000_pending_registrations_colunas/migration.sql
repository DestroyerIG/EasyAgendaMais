-- A pending_registrations de produção vem de uma migração legada e tem outro formato
-- (plan, metadata, completed, completed_at). Faltam as colunas que o cadastro usa:
-- status, cpf_cnpj, verification_sent_at e confirmed_at. Com o Supabase Auth isso passava
-- despercebido (o código caía nos fallbacks e seguia sem a linha); no login próprio a
-- confirmação do e-mail depende dela. Só acrescenta: as colunas antigas saem na limpeza.
-- Em bancos que já têm o formato novo, tudo aqui é no-op.

ALTER TABLE public.pending_registrations ADD COLUMN IF NOT EXISTS cpf_cnpj VARCHAR(20);
ALTER TABLE public.pending_registrations ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'pending';
ALTER TABLE public.pending_registrations ADD COLUMN IF NOT EXISTS verification_sent_at TIMESTAMP;
ALTER TABLE public.pending_registrations ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMP;

DO $$
BEGIN
  -- Formato antigo: cadastro concluído vira status 'completed'.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pending_registrations' AND column_name = 'completed'
  ) THEN
    UPDATE public.pending_registrations
    SET status = 'completed', confirmed_at = COALESCE(confirmed_at, completed_at)
    WHERE completed IS TRUE AND status = 'pending';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pending_registrations_status_check') THEN
    ALTER TABLE public.pending_registrations ADD CONSTRAINT pending_registrations_status_check
      CHECK (status IN ('pending', 'completed', 'canceled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_pending_registrations_status_email
  ON public.pending_registrations (status, email);
