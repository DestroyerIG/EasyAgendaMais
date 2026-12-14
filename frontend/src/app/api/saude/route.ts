// Saúde do site, para o deploy automático (.github/workflows/ci.yml). O uptime diz há quanto tempo
// este processo está no ar: logo depois de um deploy, só um contêiner novo responde com uptime baixo.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    { status: 'ok', uptime: process.uptime() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
