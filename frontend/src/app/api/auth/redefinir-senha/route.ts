import type { NextRequest } from 'next/server';
import { encaminharAuth } from '@/lib/server/authEncaminhar';

export async function POST(request: NextRequest) {
  return encaminharAuth('redefinir-senha', request, 'Não foi possível trocar a senha.');
}
