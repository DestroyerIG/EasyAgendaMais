import { redirect } from 'next/navigation';

interface AuthConfirmPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// Endereço antigo do link de confirmação. A confirmação agora é em /verificar-email.
export default async function AuthConfirmPage({ searchParams }: AuthConfirmPageProps) {
  const params = await searchParams;
  const primeiro = (valor: string | string[] | undefined) => (Array.isArray(valor) ? valor[0] : valor) || '';
  const destino = new URLSearchParams();
  const token = primeiro(params.token) || primeiro(params.codigo);
  const email = primeiro(params.email);
  if (token) destino.set('token', token);
  if (email) destino.set('email', email);
  const query = destino.toString();
  redirect(`/verificar-email${query ? `?${query}` : ''}`);
}
