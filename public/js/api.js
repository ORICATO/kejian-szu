import { session, uid } from './state/session.js';

export class ApiError extends Error {
  constructor(message, details = {}) {
    super(message);
    Object.assign(this, details);
  }
}

export async function api(path, { method = 'GET', body, signal, background = false, submissionKey } = {}) {
  const headers = {};
  if (submissionKey) headers['Idempotency-Key'] = submissionKey;
  if (session.ready && path !== '/auth/me') headers['X-Acting-User'] = String(uid());
  if (background) headers['X-Background'] = '1';
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const timer = new AbortController();
  const timeout = setTimeout(() => timer.abort(), body instanceof FormData ? 45000 : 14000);
  try {
    const response = await fetch('/api' + path, {
      method,
      headers,
      body,
      cache: 'no-store',
      signal: signal ? AbortSignal.any([timer.signal, signal]) : timer.signal,
    });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) {
      if (
        response.status === 401 &&
        (data.code === 'SESSION_CHANGED' || (data.code === 'LOGIN_REQUIRED' && uid()))
      ) {
        document.dispatchEvent(new Event('session-lost'));
      }
      throw new ApiError(data.message, {
        status: response.status,
        code: data.code,
        field: data.field,
        messageKey: data.messageKey,
        messageParams: data.messageParams,
      });
    }
    return data;
  } catch (error) {
    if (signal?.aborted || error instanceof ApiError) throw error;
    throw new ApiError(
      timer.signal.aborted ? '等待响应超时，请检查结果后重试' : '网络连接中断，请检查本机服务后重试',
      { network: true },
    );
  } finally {
    clearTimeout(timeout);
  }
}
export const send = (path, body, method = 'POST', extra = {}) => api(path, { method, body, ...extra });

// Keep the same key until the server confirms the submission or the user changes it.
const pending = new WeakMap();
export async function createOnce(form, path, body, signal) {
  const content = JSON.stringify([path, body]);
  const old = pending.get(form);
  const key = old?.content === content ? old.key : crypto.randomUUID();
  pending.set(form, { content, key });
  let result;
  try {
    result = await send(path, body, 'POST', { signal, submissionKey: key });
  } catch (error) {
    if (!error.network || signal.aborted) throw error;
    try {
      result = await api('/me/submissions/' + key, { signal });
    } catch (checkError) {
      if (checkError.status === 404 || checkError.network) throw error;
      throw checkError;
    }
  }
  pending.delete(form);
  return result;
}
