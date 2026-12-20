export class ApiError extends Error {
  status: number;
  isAuthError: boolean;
  isNetworkError: boolean;
  isTimeout: boolean;

  constructor(
    message: string,
    opts: {
      status?: number;
      isAuthError?: boolean;
      isNetworkError?: boolean;
      isTimeout?: boolean;
    } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status ?? 0;
    this.isAuthError = Boolean(opts.isAuthError);
    this.isNetworkError = Boolean(opts.isNetworkError);
    this.isTimeout = Boolean(opts.isTimeout);
  }
}

export function isApiAuthError(err: unknown): boolean {
  if (err instanceof ApiError) return err.isAuthError;
  return err instanceof Error && /expired|required|unauthorized|sign in|no longer exists/i.test(err.message);
}

export function isApiNetworkOrLagError(err: unknown): boolean {
  if (err instanceof ApiError) return err.isNetworkError || err.isTimeout;
  return err instanceof TypeError;
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const baseUrl = (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) || '';
  const fullUrl = baseUrl + url;
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 12000;
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(fullUrl, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (timedOut) {
      throw new ApiError('Connection timed out (network lag).', {
        isTimeout: true,
        isNetworkError: true,
      });
    }
    throw new ApiError(
      typeof navigator !== 'undefined' && !navigator.onLine
        ? 'You appear to be offline. Check your internet connection.'
        : err instanceof Error
          ? `Connection lost: ${err.message}`
          : 'Connection lost.',
      { isNetworkError: true }
    );
  }

  window.clearTimeout(timer);

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    const isAuth = res.status === 401;
    const isNet = res.status >= 502 && res.status <= 504;
    throw new ApiError(message, {
      status: res.status,
      isAuthError: isAuth,
      isNetworkError: isNet,
    });
  }
  return data as T;
}
