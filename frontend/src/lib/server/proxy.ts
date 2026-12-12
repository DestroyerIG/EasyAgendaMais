import { NextResponse } from 'next/server';
import { CABECALHO_IP, CABECALHO_SEGREDO, cabecalhosDoCliente } from '@/lib/server/clienteIp';

export const BACKEND_URL =
  process.env.BACKEND_API_URL || 'http://localhost:5000/api/v1';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'host',
  'accept-encoding',
  'content-encoding',
]);

/**
 * Os ids das rotas do BFF entram no caminho do backend sem codificação. Um segmento "." ou ".." (inclusive
 * codificado, como %2e%2e) faria o fetch normalizar o caminho e alcançar outra rota da API.
 */
export function caminhoSeguro(path: string): boolean {
  if (typeof path !== 'string' || !path.startsWith('/')) return false;
  const semQuery = path.split(/[?#]/)[0] ?? '';
  for (const segmento of semQuery.split('/')) {
    let decodificado: string;
    try {
      decodificado = decodeURIComponent(segmento);
    } catch {
      return false;
    }
    if (decodificado === '.' || decodificado === '..' || decodificado.includes('\\')) return false;
  }
  return true;
}

const REQUISICAO_INVALIDA = () =>
  NextResponse.json({ success: false, message: 'Requisição inválida' }, { status: 400 });

function buildBackendUrl(request: Request, path: string) {
  const requestUrl = new URL(request.url);
  return `${BACKEND_URL}${path}${requestUrl.search}`;
}

function copyResponseHeaders(source: Headers, target: Headers) {
  source.forEach((value, key) => {
    const lowerKey = key.toLowerCase();

    if (HOP_BY_HOP_HEADERS.has(lowerKey)) return;

    if (lowerKey === 'set-cookie') {
      target.append(key, value);
      return;
    }

    target.set(key, value);
  });
}

export function buildHeaders(request: Request) {
  const headers = new Headers();

  request.headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase();

    if (HOP_BY_HOP_HEADERS.has(lowerKey)) return;

    headers.set(key, value);
  });

  const cookie = request.headers.get('cookie');
  if (cookie) {
    headers.set('cookie', cookie);
  }

  // O navegador não escolhe o próprio IP: estes dois só saem daqui, com o IP visto pelo proxy da frente.
  headers.delete(CABECALHO_IP);
  headers.delete(CABECALHO_SEGREDO);
  for (const [nome, valor] of Object.entries(cabecalhosDoCliente(request))) headers.set(nome, valor);

  return headers;
}

async function readBody(
  request: Request,
  method: string
): Promise<BodyInit | undefined> {
  if (method === 'GET' || method === 'HEAD') {
    return undefined;
  }

  const contentLength = request.headers.get('content-length');
  if (!contentLength || contentLength === '0') {
    return undefined;
  }

  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    return await request.text();
  }

  if (
    contentType.includes('application/x-www-form-urlencoded') ||
    contentType.includes('text/plain')
  ) {
    return await request.text();
  }

  return await request.arrayBuffer();
}

export async function proxyRequest(
  request: Request,
  path: string,
  method?: string
) {
  if (!caminhoSeguro(path)) return REQUISICAO_INVALIDA();
  const requestMethod = method || request.method;
  const backendUrl = buildBackendUrl(request, path);

  try {
    const headers = buildHeaders(request);
    const body = await readBody(request, requestMethod);

    if (body === undefined) {
      headers.delete('content-type');
      headers.delete('content-length');
    }

    const backendResponse = await fetch(backendUrl, {
      method: requestMethod,
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
    });

    const responseText = await backendResponse.text();

    const responseHeaders = new Headers();
    copyResponseHeaders(backendResponse.headers, responseHeaders);

    return new NextResponse(responseText, {
      status: backendResponse.status,
      statusText: backendResponse.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('Proxy request failed', {
      backendUrl,
      method: requestMethod,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });

    return NextResponse.json(
      {
        success: false,
        message: 'Erro ao comunicar com o backend',
        error: {
          code: 'PROXY_REQUEST_FAILED',
          details: error instanceof Error ? error.message : String(error),
        },
      },
      { status: 503 }
    );
  }
}
/**
 * GET que devolve um arquivo (CSV, zip): repassa os bytes sem ler como texto, porque o texto
 * perderia o BOM do CSV (e corromperia um binário). Mantém a query, o content-type e o nome do arquivo.
 */
export async function proxyArquivo(request: Request, path: string) {
  if (!caminhoSeguro(path)) return REQUISICAO_INVALIDA();
  const backendUrl = buildBackendUrl(request, path);

  try {
    const upstream = await fetch(backendUrl, {
      method: 'GET',
      headers: buildHeaders(request),
      cache: 'no-store',
      redirect: 'manual',
    });

    const responseHeaders = new Headers();
    for (const nome of ['content-type', 'content-disposition']) {
      const valor = upstream.headers.get(nome);
      if (valor) responseHeaders.set(nome, valor);
    }

    return new NextResponse(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('Proxy de arquivo falhou', { backendUrl, error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json(
      { success: false, message: 'Erro ao comunicar com o backend' },
      { status: 502 },
    );
  }
}
