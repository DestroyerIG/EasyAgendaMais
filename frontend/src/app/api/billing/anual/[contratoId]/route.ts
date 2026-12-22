import { proxyRequest } from '@/lib/server/proxy';

export async function GET(request: Request, context: { params: Promise<{ contratoId: string }> }) {
  const { contratoId } = await context.params;

  return proxyRequest(request, `/billing/anual/${encodeURIComponent(contratoId)}`, 'GET');
}
