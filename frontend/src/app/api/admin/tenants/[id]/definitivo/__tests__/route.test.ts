// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

// Sem a rota de repasse, a exclusão responde 404 ("Recurso não encontrado") antes de chegar ao backend.
const proxyRequest = vi.hoisted(() => vi.fn().mockResolvedValue(new Response('{}')));
vi.mock('@/lib/server/proxy', () => ({ proxyRequest }));

describe('DELETE /api/admin/tenants/:id/definitivo', () => {
  it('repassa a exclusão definitiva ao backend', async () => {
    const { DELETE } = await import('../route');
    await DELETE(new Request('http://localhost:3000/api/x', { method: 'DELETE' }), {
      params: Promise.resolve({ id: 't1' }),
    });
    expect(proxyRequest).toHaveBeenCalledWith(expect.any(Request), '/admin/tenants/t1/definitivo', 'DELETE');
  });
});
