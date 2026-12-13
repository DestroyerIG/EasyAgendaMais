import type { NextRequest } from 'next/server';
import { encaminharAuth } from '@/lib/server/authEncaminhar';

// Link do e-mail de confirmação: conclui o cadastro e abre a sessão.
export async function POST(request: NextRequest) {
  return encaminharAuth('confirmar-email', request, 'Não foi possível confirmar o e-mail.');
}
