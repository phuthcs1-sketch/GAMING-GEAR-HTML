// =========================================
// GEARNEXUS — Auth Engine (JWT + API)
// =========================================

const AUTH_KEY = 'gearnexus_user';

function getUser() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY)) || null;
  } catch {
    return null;
  }
}

function saveUser(user) {
  if (user) localStorage.setItem(AUTH_KEY, JSON.stringify(user));
  else localStorage.removeItem(AUTH_KEY);
}

function isLoggedIn() {
  return Boolean(getToken() && getUser());
}

async function refreshAuthSession() {
  if (!getToken()) {
    saveUser(null);
    updateAuthNav();
    return null;
  }
  try {
    const data = await apiFetch('/auth/me');
    saveUser(data.user);
    updateAuthNav();
    return data.user;
  } catch {
    setToken(null);
    saveUser(null);
    updateAuthNav();
    return null;
  }
}

async function logout() {
  try {
    if (getToken()) {
      await apiFetch('/auth/logout', { method: 'POST' });
    }
  } catch {
    // Bỏ qua lỗi mạng khi đăng xuất
  }
  setToken(null);
  saveUser(null);
  if (typeof setActivePromo === 'function') setActivePromo(null);
  if (typeof resetClientSessionCache === 'function') resetClientSessionCache();
  window.location.href = 'index.html';
}

function updateAuthNav() {
  const user = isLoggedIn() ? getUser() : null;
  const authArea = document.getElementById('auth-nav');
  if (!authArea) return;

  if (user) {
    authArea.innerHTML = `
      <div class="nav-user-wrap">
        <span class="nav-user-name">🎮 ${escapeHtml(user.name)}</span>
        <button class="btn btn-ghost btn-sm" onclick="logout()">Đăng xuất</button>
      </div>
    `;
  } else {
    authArea.innerHTML = `
      <a href="login.html" class="btn btn-ghost btn-sm">Đăng nhập</a>
      <a href="register.html" class="btn btn-primary btn-sm">Đăng ký</a>
    `;
  }
}

document.addEventListener('DOMContentLoaded', updateAuthNav);