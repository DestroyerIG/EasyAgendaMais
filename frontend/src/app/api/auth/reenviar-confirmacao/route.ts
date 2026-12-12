import type { NextRequest } from 'next/server';
import { encaminharAuth } from '@/lib/server/authEncaminhar';

export async function POST(request: NextRequest) {
  return encaminharAuth('reenviar-confirmacao', request, 'Não foi possível reenviar o e-mail de confirmação.');
}
