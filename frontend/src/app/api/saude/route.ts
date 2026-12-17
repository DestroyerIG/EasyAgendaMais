// Saúde do site, para o deploy automático (.github/scripts/deploy.mjs), que confere o commit da imagem.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    { status: 'ok', uptime: process.uptime(), versao: process.env.GIT_SHA || null },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
