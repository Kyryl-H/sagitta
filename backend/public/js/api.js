// Wrapper around fetch: handles JSON requests and refreshes expired sessions.
// Returns null when the session is gone: the page is already on its way to /login,
// so callers must stop (`if (!result) return;`).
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
      // Come back to this page after login (the login page validates ?next=)
      const next = encodeURIComponent(location.pathname + location.search);
      window.location.href = `/login?next=${next}`;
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
