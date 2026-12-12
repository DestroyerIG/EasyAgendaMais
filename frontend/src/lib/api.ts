import axios, {
  AxiosError,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';
import { isPublicAuthPath } from '@/lib/publicRoutes';

type RetryableRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
};

type ApiSuccessPayload<T = unknown> = {
  success: true;
  data: T;
  meta?: unknown;
  message?: string;
};

type RefreshResponse = {
  user?: unknown;
};

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 150000, // 150s — comporta o wake-up do Render free tier (~120s)
});

let refreshPromise: Promise<void> | null = null;

// Rotas de login: um 401 delas é resposta (senha errada, link vencido), não sessão expirada.
const ROTAS_SEM_RENOVACAO = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/confirmar-email',
  '/auth/reenviar-confirmacao',
  '/auth/esqueci-senha',
  '/auth/redefinir-senha',
  '/auth/google/',
];

export const shouldSkipRefreshByUrl = (url: string) => ROTAS_SEM_RENOVACAO.some((rota) => url.includes(rota));

const getErrorCode = (data: unknown) => {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const payload = data as {
    error?: string | { code?: unknown };
    errorCode?: unknown;
  };

  if (typeof payload.errorCode === 'string') {
    return payload.errorCode;
  }

  if (payload.error && typeof payload.error === 'object' && typeof payload.error.code === 'string') {
    return payload.error.code;
  }

  return null;
};

const getEstadoBloqueio = (data: unknown): 'carencia' | 'bloqueada' | null => {
  if (!data || typeof data !== 'object') return null;
  const details = (data as { details?: unknown }).details;
  if (!details || typeof details !== 'object') return null;
  const estado = (details as { estado?: unknown }).estado;
  return estado === 'carencia' || estado === 'bloqueada' ? estado : null;
};

const shouldRedirectToBilling = (url: string) => {
  if (typeof window === 'undefined') {
    return false;
  }

  // A busca do painel mostra só as telas na conta bloqueada; não pode recarregar a página.
  if (url === '/busca' || url.startsWith('/busca?')) {
    return false;
  }

  const pathname = window.location.pathname;
  const isBillingPage =
    pathname === '/planos' ||
    pathname.startsWith('/planos/') ||
    pathname === '/pagamento' ||
    pathname.startsWith('/pagamento/') ||
    pathname === '/dashboard/planos' ||
    pathname.startsWith('/dashboard/planos/') ||
    pathname === '/dashboard/assinatura' ||
    pathname.startsWith('/dashboard/assinatura/');
  const isBillingRequest =
    url.includes('/billing/status') ||
    url.includes('/billing/checkout/session') ||
    url.includes('/billing/pix/') ||
    url.includes('/business/account-profile');

  return !isBillingPage && !isBillingRequest;
};

const notifySessionExpired = () => {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new Event('auth:session-expired'));

  const currentPath = window.location.pathname;
  if (!isPublicAuthPath(currentPath)) {
    window.location.replace('/login');
  }
};

const ensureSessionRefresh = async () => {
  if (!refreshPromise) {
    refreshPromise = api
      .post<RefreshResponse>('/auth/refresh')
      .then(() => undefined)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
};

api.interceptors.response.use(
  (response: AxiosResponse) => {
    if (
      response.data &&
      typeof response.data === 'object' &&
      (response.data as Record<string, unknown>).success === true &&
      'data' in (response.data as Record<string, unknown>)
    ) {
      const payload = response.data as ApiSuccessPayload;

      response.data = payload.data;
      // O envelope inteiro fica à mão para respostas com campos além de data e meta (ex.: cartões do SuperAdmin).
      (response as AxiosResponse & { envelope?: unknown }).envelope = payload;

      if (payload.meta !== undefined) {
        (response as AxiosResponse & { meta?: unknown }).meta = payload.meta;
      }

      if (payload.message !== undefined) {
        (response as AxiosResponse & { message?: string }).message = payload.message;
      }
    }

    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;

    if (error.response?.data && typeof error.response.data === 'object') {
      const data = error.response.data as {
        error?: { code?: string; message?: string; details?: string[] } | string;
        details?: string[];
        errorCode?: string;
      };

      if (typeof data.error === 'object' && data.error?.message) {
        const details = data.error.details as unknown;
        const code = data.error.code;
        (error.response.data as Record<string, unknown>).error = data.error.message;

        if (typeof code === 'string' && code.trim().length > 0) {
          (error.response.data as Record<string, unknown>).errorCode = code;
        }

        if (details) {
          (error.response.data as Record<string, unknown>).details = details;
        }
      }
    }

    const status = error.response?.status;
    const url = originalRequest?.url || '';

    if (
      status === 402 &&
      getErrorCode(error.response?.data) === 'SUBSCRIPTION_REQUIRED' &&
      shouldRedirectToBilling(url)
    ) {
      const estado = getEstadoBloqueio(error.response?.data);
      // Carência: a escrita foi barrada, mas a dona fica na tela e vê a mensagem.
      if (estado === 'carencia') return Promise.reject(error);
      // Bancada: a profissional não vai para a tela de assinatura (o AppShell a devolveria para
      // /bancada, em loop). A própria bancada mostra o aviso neutro de agenda pausada.
      if (window.location.pathname === '/bancada' || window.location.pathname.startsWith('/bancada/')) {
        return Promise.reject(error);
      }
      window.location.replace(estado === 'bloqueada' ? '/dashboard/assinatura' : '/pagamento');
      return Promise.reject(error);
    }

    if (!originalRequest || status !== 401) {
      return Promise.reject(error);
    }

    if (originalRequest._retry) {
      return Promise.reject(error);
    }

    if (shouldSkipRefreshByUrl(url)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      await ensureSessionRefresh();
      return api(originalRequest);
    } catch (refreshError) {
      if (!url.includes('/auth/me')) {
        notifySessionExpired();
      }
      return Promise.reject(refreshError);
    }
  }
);

export default api;
