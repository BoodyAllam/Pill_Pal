const STORAGE_KEY = 'pillpal_staff_session_v1';

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class PortalApi {
  constructor(baseUrl) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.accessToken = null;
    this.refreshToken = null;
    this.user = null;
    this._refreshing = null;
    this._sessionEpoch = 0;
    this.onSessionExpired = null;
    this._restore();
  }

  _restore() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s?.accessToken && s?.refreshToken && s?.user) {
        this.accessToken = s.accessToken;
        this.refreshToken = s.refreshToken;
        this.user = s.user;
      }
    } catch {
      this._clearStorage();
    }
  }

  _persist() {
    try {
      if (this.accessToken && this.refreshToken && this.user) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
          accessToken: this.accessToken,
          refreshToken: this.refreshToken,
          user: this.user,
        }));
      } else {
        this._clearStorage();
      }
    } catch {
      // ignore storage quota failures
    }
  }

  _clearStorage() {
    try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
  }

  setSession({ accessToken, refreshToken, user }) {
    this._sessionEpoch += 1;
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.user = user;
    this._persist();
  }

  clearSession() {
    this._sessionEpoch += 1;
    this.accessToken = null;
    this.refreshToken = null;
    this.user = null;
    this._refreshing = null;
    this._clearStorage();
  }

  assetUrl(pathOrUrl) {
    if (!pathOrUrl) return '';
    return String(pathOrUrl).startsWith('http') ? pathOrUrl : `${this.baseUrl}${pathOrUrl}`;
  }

  async login(identifier, password) {
    const res = await this._rawJson('POST', '/api/v1/auth/login', { identifier, password }, false);
    const allowed = ['ADMIN', 'REVIEWER', 'PARTNER_STAFF', 'AUDITOR'];
    if (!allowed.includes(res.user?.role)) {
      throw new ApiError(403, 'ERR_STAFF_ONLY', 'Staff account required');
    }
    this.setSession(res);
    return res.user;
  }

  async logout() {
    const rt = this.refreshToken;
    this.clearSession();
    if (rt) {
      await fetch(`${this.baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      }).catch(() => {});
    }
  }

  get(p) { return this._rawJson('GET', `/api/v1${p}`); }
  post(p, body) { return this._rawJson('POST', `/api/v1${p}`, body); }
  patch(p, body) { return this._rawJson('PATCH', `/api/v1${p}`, body); }
  put(p, body) { return this._rawJson('PUT', `/api/v1${p}`, body); }
  del(p) { return this._rawJson('DELETE', `/api/v1${p}`); }

  async fetchPrivateBlobUrl(path) {
    const res = await this._sendWithRefresh(`${this.baseUrl}/api/v1${path}`, { method: 'GET' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new ApiError(res.status, err.code ?? 'ERR_FETCH', err.message ?? 'Failed to load binary');
    }
    return URL.createObjectURL(await res.blob());
  }

  async _rawJson(method, urlPath, body, withAuth = true) {
    const res = await this._sendWithRefresh(`${this.baseUrl}${urlPath}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }, withAuth);

    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(res.status, data?.code ?? 'ERR_HTTP', data?.message ?? res.statusText, data?.details);
    }
    return data;
  }

  async _sendWithRefresh(url, init, withAuth = true) {
    const doFetch = () => fetch(url, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        ...(withAuth && this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
      },
    });
    let res = await doFetch();
    if (withAuth && res.status === 401 && this.refreshToken) {
      const peek = await res.clone().json().catch(() => null);
      if (peek?.code === 'ERR_TOKEN_INVALID' && (await this._refreshSingle())) {
        res = await doFetch();
      }
    }
    return res;
  }

  _refreshSingle() {
    if (this._refreshing) return this._refreshing;
    const epoch = this._sessionEpoch;
    this._refreshing = this._doRefresh(epoch).finally(() => {
      this._refreshing = null;
    });
    return this._refreshing;
  }

  async _doRefresh(epoch) {
    if (!this.refreshToken) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: this.refreshToken }),
      });
      if (epoch !== this._sessionEpoch || !this.refreshToken) return false;
      if (!res.ok) {
        this.clearSession();
        this.onSessionExpired?.();
        return false;
      }
      const next = await res.json();
      if (epoch !== this._sessionEpoch) return false;
      this.setSession(next);
      return true;
    } catch {
      return false;
    }
  }
}
