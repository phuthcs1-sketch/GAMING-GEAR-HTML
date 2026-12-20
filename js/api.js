// =========================================
// GEARNEXUS — API Client & Shared Helpers
// =========================================

const API_BASE =
  window.location.protocol === 'file:' ||
  ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '3000')
    ? 'http://localhost:3000/api'
    : '/api';

const TOKEN_KEY = 'gearnexus_token';
const PRODUCT_CACHE = new Map();

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cacheProducts(list) {
  if (!Array.isArray(list)) return;
  for (const p of list) {
    if (p && p.id != null) PRODUCT_CACHE.set(Number(p.id), p);
  }
}

async function fetchProductCached(id) {
  const numId = Number(id);
  if (!Number.isInteger(numId)) return null;
  if (PRODUCT_CACHE.has(numId)) return PRODUCT_CACHE.get(numId);
  try {
    const data = await apiFetch(`/products/${numId}`);
    if (data && data.product) {
      cacheProducts([data.product]);
      if (Array.isArray(data.related)) cacheProducts(data.related);
      return data.product;
    }
    return null;
  } catch {
    return null;
  }
}

async function apiFetch(endpoint, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  // Nếu token hết hạn / không hợp lệ thì xóa phiên cũ (bỏ qua login/register)
  if (
    res.status === 401 &&
    token &&
    !endpoint.startsWith('/auth/login') &&
    !endpoint.startsWith('/auth/register')
  ) {
    setToken(null);
    localStorage.removeItem('gearnexus_user');
    if (typeof updateAuthNav === 'function') updateAuthNav();
  }

  if (!res.ok) {
    const err = new Error(data.message || `Lỗi máy chủ (HTTP ${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let _configSynced = false;
async function syncServerConfig() {
  if (_configSynced) return;
  try {
    const data = await apiFetch('/products/meta/config');
    if (data && data.shipping && typeof CONFIG !== 'undefined') {
      CONFIG.shipping.freeThreshold = Number(data.shipping.freeThreshold);
      CONFIG.shipping.defaultFee = Number(data.shipping.defaultFee);
      CONFIG.shipping.estimatedDays = data.shipping.estimatedDays || CONFIG.shipping.estimatedDays;
    }
    _configSynced = true;
  } catch {
    // Giữ giá trị mặc định từ js/config.js nếu API chưa sẵn sàng
  }
}

let _appReadyPromise = null;
function ensureAppReady() {
  if (!_appReadyPromise) {
    _appReadyPromise = (async () => {
      await syncServerConfig();
      if (typeof refreshAuthSession === 'function') await refreshAuthSession();
      if (typeof initCartAndWishlist === 'function') await initCartAndWishlist();
    })();
  }
  return _appReadyPromise;
}