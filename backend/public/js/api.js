// Wrapper around fetch: handles JSON requests and refreshes expired sessions
export async function api(url, { method = 'GET', body } = {}) {
  const send = () =>
    fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });

  let res = await send();

  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    const refresh = await fetch('/api/auth/refresh', { method: 'POST' });

    if (refresh.status === 204 || refresh.status === 409) {
      res = await send();
    } else {
      window.location.href = '/login';
      return null;
    }
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);

  return {
    ok: res.ok,
    status: res.status,
    data,
  };
}
