import { proxyRequest } from '@/lib/server/proxy';
export async function POST(request: Request, { params }: { params: Promise<{ id: string; contratoId: string }> }) {
  const { id, contratoId } = await params;
  return proxyRequest(request, `/admin/subscriptions/${id}/anual/${contratoId}/estornar`, 'POST');
}
