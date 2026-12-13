-- Passa para public.users o que o login próprio precisa do Supabase Auth (seção 3 do plano, passos 2 a 4).
-- Roda depois do copiar-banco.sh e do `prisma migrate deploy` (precisa de users.google_sub).
-- Pode rodar de novo: só muda o que ainda não está igual.
--
--   psql "$DESTINO_DB_URL" -X -f prisma/migracao/senhas-e-google.sql
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'google_sub') THEN
    RAISE EXCEPTION 'Falta users.google_sub: rode npx prisma migrate deploy antes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                 WHERE table_schema = 'migracao_supabase' AND table_name = 'auth_users') THEN
    RAISE EXCEPTION 'Falta migracao_supabase.auth_users: rode o copiar-banco.sh antes.';
  END IF;
END $$;

-- Só hashes bcrypt do Supabase ($2a$/$2b$/$2y$, 60 caracteres). Conta só do Google não tem senha lá.
CREATE TEMP TABLE senha_supabase ON COMMIT DROP AS
SELECT id, email, encrypted_password AS hash, email_confirmed_at
FROM migracao_supabase.auth_users
WHERE encrypted_password ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$';

-- 1. Senha. O Supabase é quem guardava a senha em uso (trocas de senha passavam por ele): vale a dele.
WITH alterados AS (
  UPDATE public.users u
  SET password_hash = s.hash
  FROM senha_supabase s
  WHERE u.supabase_user_id = s.id
    AND u.password_hash IS DISTINCT FROM s.hash
  RETURNING 1
)
SELECT count(*) AS "senhas pelo id do Supabase" FROM alterados;

-- Usuário sem ligação com o Supabase: pelo e-mail, e só se ele ainda não tem senha própria.
WITH alterados AS (
  UPDATE public.users u
  SET password_hash = s.hash
  FROM senha_supabase s
  WHERE u.supabase_user_id IS NULL
    AND lower(u.email) = s.email
    AND u.password_hash !~ '^\$2[aby]\$'
  RETURNING 1
)
SELECT count(*) AS "senhas pelo e-mail" FROM alterados;

-- 2. E-mail confirmado no Supabase vale como confirmado aqui. Nunca desconfirma.
WITH alterados AS (
  UPDATE public.users u
  SET email_verified = true,
      email_verified_at = COALESCE(u.email_verified_at, a.email_confirmed_at)
  FROM migracao_supabase.auth_users a
  WHERE u.supabase_user_id = a.id
    AND a.email_confirmed_at IS NOT NULL
    AND NOT u.email_verified
  RETURNING 1
)
SELECT count(*) AS "e-mails confirmados" FROM alterados;

-- 3. Conta Google: o `sub` (provider_id) liga o login com Google feito pelo backend.
-- Um sub já usado por outro usuário fica de fora e aparece na conferência abaixo.
WITH google AS (
  SELECT DISTINCT ON (user_id) user_id, provider_id
  FROM migracao_supabase.google
  ORDER BY user_id, provider_id
), alterados AS (
  UPDATE public.users u
  SET google_sub = g.provider_id
  FROM google g
  WHERE u.supabase_user_id = g.user_id
    AND u.google_sub IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.users x WHERE x.google_sub = g.provider_id)
  RETURNING 1
)
SELECT count(*) AS "contas Google ligadas" FROM alterados;

-- 4. Cadastro que ainda espera confirmação: a senha escolhida estava só no Supabase. Com ela aqui, a
-- pessoa pede um link novo na tela (o link antigo era do Supabase) e entra com a mesma senha.
WITH alterados AS (
  UPDATE public.pending_registrations p
  SET password_hash = s.hash
  FROM senha_supabase s
  WHERE lower(p.email) = s.email
    AND p.status = 'pending'
    AND (p.password_hash IS NULL OR p.password_hash !~ '^\$2[aby]\$')
  RETURNING 1
)
SELECT count(*) AS "cadastros pendentes com senha" FROM alterados;

COMMIT;

-- Conferência: quem ficou sem senha (só entra pelo Google, ou cria senha em "Esqueci minha senha").
SELECT
  count(*) FILTER (WHERE password_hash ~ '^\$2[aby]\$')                       AS "com senha",
  count(*) FILTER (WHERE password_hash !~ '^\$2[aby]\$' AND google_sub IS NOT NULL) AS "só Google",
  count(*) FILTER (WHERE password_hash !~ '^\$2[aby]\$' AND google_sub IS NULL)     AS "sem senha nem Google",
  count(*) FILTER (WHERE NOT email_verified)                                  AS "e-mail não confirmado"
FROM public.users;

-- Contas Google do Supabase que não acharam usuário aqui (ou cujo sub já estava em outro).
SELECT g.user_id AS "id no Supabase", a.email
FROM migracao_supabase.google g
LEFT JOIN migracao_supabase.auth_users a ON a.id = g.user_id
WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.google_sub = g.provider_id);
