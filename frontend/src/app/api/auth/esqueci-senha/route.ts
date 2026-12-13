import type { NextRequest } from 'next/server';
import { encaminharAuth } from '@/lib/server/authEncaminhar';

export async function POST(request: NextRequest) {
  return encaminharAuth('esqueci-senha', request, 'Não foi possível enviar o link agora. Tente de novo.');
}
