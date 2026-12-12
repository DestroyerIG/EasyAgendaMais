#!/bin/sh
# Copia o banco do Supabase cloud para o Postgres da VPS (etapa 8 do plano:
# docs/design/auth-proprio-postgres.md, seção 3, passos 1 a 4).
#
# - Schema public inteiro (tabelas, dados, índices, funções, histórico do Prisma), sem dono e sem GRANTs.
# - De auth.users e auth.identities, só o necessário para o login próprio: hash da senha, e-mail
#   confirmado e conta Google. Vão para o schema migracao_supabase do destino, e o
#   senhas-e-google.sql passa para public.users depois do `prisma migrate deploy`.
# - Storage não entra: as fotos vão pelo dist/scripts/migrar-fotos.js.
#
# Roda no contêiner do backend (a imagem tem pg_dump e psql 17). As URLs vêm do ambiente, nunca da linha
# de comando (ficariam no histórico):
#   ORIGEM_DB_URL  Supabase cloud, pelo Session pooler (porta 5432). A conexão direta é só IPv6.
#   DESTINO_DB_URL Postgres da VPS, com o mesmo usuário que o backend usa (ele vira o dono das tabelas).
#
#   sh prisma/migracao/copiar-banco.sh              # destino precisa estar vazio
#   sh prisma/migracao/copiar-banco.sh --substituir # APAGA o schema public do destino antes (ensaio)
set -eu

: "${ORIGEM_DB_URL:?Defina ORIGEM_DB_URL}"
: "${DESTINO_DB_URL:?Defina DESTINO_DB_URL}"

DIR=$(cd "$(dirname "$0")" && pwd)
TRAB=$(mktemp -d /tmp/migracao.XXXXXX)
chmod 700 "$TRAB"
# O dump e os CSVs têm hashes de senha: não ficam no disco depois.
trap 'rm -rf "$TRAB"' EXIT INT TERM

origem() { psql "$ORIGEM_DB_URL" -X -v ON_ERROR_STOP=1 "$@"; }
destino() { psql "$DESTINO_DB_URL" -X -v ON_ERROR_STOP=1 "$@"; }

echo "== Versões"
versao_origem=$(origem -Atc 'show server_version_num')
versao_destino=$(destino -Atc 'show server_version_num')
echo "origem: $versao_origem  destino: $versao_destino  $(pg_dump --version)"
if [ "$versao_destino" -lt "$versao_origem" ]; then
  echo "O Postgres da VPS precisa ser da mesma versão principal do Supabase, ou mais novo." >&2
  exit 1
fi

echo "== Destino"
tabelas=$(destino -Atc "select count(*) from information_schema.tables where table_schema = 'public'")
if [ "$tabelas" != "0" ]; then
  if [ "${1:-}" = "--substituir" ]; then
    echo "Apagando o schema public do destino ($tabelas tabela(s)), como pedido em --substituir."
    destino -qc 'drop schema if exists migracao_supabase cascade; drop schema public cascade; create schema public;'
  else
    echo "O destino já tem $tabelas tabela(s) em public. Use um banco vazio, ou --substituir num ensaio." >&2
    exit 1
  fi
fi

echo "== Dump do schema public"
pg_dump "$ORIGEM_DB_URL" --schema=public --format=custom --no-owner --no-privileges --file="$TRAB/public.dump"

echo "== Senhas, e-mails confirmados e contas Google (auth)"
origem -qc "\copy (select id, lower(email), encrypted_password, email_confirmed_at from auth.users where email is not null) to '$TRAB/auth_users.csv' with (format csv)"
origem -qc "\copy (select user_id, provider_id from auth.identities where provider = 'google') to '$TRAB/google.csv' with (format csv)"

echo "== Objetos do Supabase que o dump cita (schemas auth e storage, papéis, auth.uid)"
destino -q -f "$DIR/../local/supabase-stub.sql"

echo "== Restore"
# Conforme a versão, o dump traz ou não o CREATE SCHEMA public.
if pg_restore --list "$TRAB/public.dump" | grep -q ' SCHEMA - public '; then
  destino -qc 'drop schema public cascade'
fi
pg_restore --dbname="$DESTINO_DB_URL" --no-owner --no-privileges --exit-on-error --single-transaction "$TRAB/public.dump"

echo "== Dados de auth no schema migracao_supabase"
destino -q <<SQL
drop schema if exists migracao_supabase cascade;
create schema migracao_supabase;
create table migracao_supabase.auth_users (
  id uuid primary key, email text, encrypted_password text, email_confirmed_at timestamptz
);
create table migracao_supabase.google (user_id uuid not null, provider_id text not null);
\copy migracao_supabase.auth_users from '$TRAB/auth_users.csv' with (format csv)
\copy migracao_supabase.google from '$TRAB/google.csv' with (format csv)
SQL

echo "== Conferência (origem x destino)"
falhas=0
for tabela in businesses users professionals clients appointments services pending_registrations client_photos _prisma_migrations; do
  a=$(origem -Atc "select count(*) from public.\"$tabela\"" 2>/dev/null || echo "-")
  b=$(destino -Atc "select count(*) from public.\"$tabela\"" 2>/dev/null || echo "-")
  marca="ok"
  if [ "$a" != "$b" ]; then marca="DIFERENTE"; falhas=$((falhas + 1)); fi
  printf '  %-24s %8s %8s  %s\n' "$tabela" "$a" "$b" "$marca"
done
a=$(origem -Atc 'select count(*) from auth.users where email is not null')
b=$(destino -Atc 'select count(*) from migracao_supabase.auth_users')
printf '  %-24s %8s %8s\n' "auth.users" "$a" "$b"
[ "$a" = "$b" ] || falhas=$((falhas + 1))

if [ "$falhas" -ne 0 ]; then
  echo "Contagens diferentes: confira antes de seguir. Com o site no ar, a origem pode ter mudado no meio." >&2
  exit 1
fi
echo "Cópia concluída. Próximos passos: npx prisma migrate deploy; psql -f prisma/migracao/senhas-e-google.sql."
