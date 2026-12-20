// =========================================
// GEARNEXUS — Cart, Wishlist & Promo (API + Guest Fallback)
// =========================================

const CART_KEY = 'gearnexus_cart';
const WISHLIST_KEY = 'gearnexus_wishlist';
const PROMO_KEY = 'gearnexus_active_promo';

let _serverCart = {
  items: [],
  count: 0,
  subtotal: 0,
  shippingFee: 0,
  freeThreshold: 1000000,
};
let _serverWishlistIds = new Set();

function resetClientSessionCache() {
  _serverCart = {
    items: [],
    count: 0,
    subtotal: 0,
    shippingFee: 0,
    freeThreshold: CONFIG.shipping.freeThreshold,
  };
  _serverWishlistIds = new Set();
}

function applyServerCart(data) {
  _serverCart = {
    items: Array.isArray(data.items) ? data.items : [],
    count: Number(data.count || 0),
    subtotal: Number(data.subtotal || 0),
    shippingFee: Number(data.shippingFee || 0),
    freeThreshold: Number(data.freeThreshold || CONFIG.shipping.freeThreshold),
  };
  cacheProducts(_serverCart.items.map((i) => i.product));
  updateCartBadge();
}

// ---- Tải dữ liệu giỏ & yêu thích từ SQL Server ----
async function loadCartFromServer() {
  if (!isLoggedIn()) {
    updateCartBadge();
    return null;
  }
  try {
    const data = await apiFetch('/cart');
    applyServerCart(data);
    return _serverCart;
  } catch {
    updateCartBadge();
    return null;
  }
}

async function loadWishlistFromServer() {
  if (!isLoggedIn()) return [];
  try {
    const data = await apiFetch('/wishlist');
    _serverWishlistIds = new Set((data.ids || []).map(Number));
    if (Array.isArray(data.items)) cacheProducts(data.items);
    return [..._serverWishlistIds];
  } catch {
    return [];
  }
}

async function initCartAndWishlist() {
  if (isLoggedIn()) {
    await Promise.all([loadCartFromServer(), loadWishlistFromServer()]);
  } else {
    updateCartBadge();
  }
}

// Đồng bộ giỏ localStorage lên DB ngay sau khi đăng nhập
async function syncGuestCartToServer() {
  const guestCart = getGuestCart();
  if (!guestCart.length || !isLoggedIn()) return;
  try {
    const data = await apiFetch('/cart/sync', {
      method: 'POST',
      body: JSON.stringify({ items: guestCart }),
    });
    localStorage.removeItem(CART_KEY);
    applyServerCart(data);
  } catch {
    // Giữ lại localStorage nếu đồng bộ tạm lỗi
  }
}

// Đảm bảo thông tin sản phẩm trong giỏ khách vãng lai luôn lấy mới từ API
async function ensureCartProductsLoaded() {
  if (isLoggedIn()) return;
  const guestCart = getGuestCart();
  if (!guestCart.length) return;

  const valid = [];
  await Promise.all(
    guestCart.map(async (item) => {
      const product = await fetchProductCached(item.productId);
      if (product) valid.push(item);
    })
  );
  if (valid.length !== guestCart.length) {
    saveGuestCart(valid);
  }
}

// ---- Guest localStorage helpers ----
function getGuestCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY)) || [];
  } catch {
    return [];
  }
}

function saveGuestCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartBadge();
}

// ---- Quản lý Giỏ hàng (dùng chung cho cả guest & logged-in) ----
function getCart() {
  if (isLoggedIn()) {
    return _serverCart.items.map((i) => ({ productId: i.productId, qty: i.qty }));
  }
  return getGuestCart();
}

async function addToCart(productId, qty = 1) {
  const id = Number(productId);
  const amount = Math.max(1, parseInt(qty, 10) || 1);

  if (isLoggedIn()) {
    try {
      const data = await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ productId: id, qty: amount }),
      });
      applyServerCart(data);
      const cached = PRODUCT_CACHE.get(id);
      const label = cached ? `"${cached.name}"` : 'Sản phẩm';
      showToast(`🛒 ${label} đã được thêm vào giỏ hàng!`, 'success');
      return true;
    } catch (err) {
      showToast(err.message || 'Không thể thêm vào giỏ hàng.', 'error');
      return false;
    }
  }

  const product = await fetchProductCached(id);
  if (!product) {
    showToast('Không tìm thấy sản phẩm.', 'error');
    return false;
  }
  if (product.stock < 1) {
    showToast('Sản phẩm đã hết hàng.', 'error');
    return false;
  }

  const cart = getGuestCart();
  const idx = cart.findIndex((item) => Number(item.productId) === id);
  if (idx > -1) {
    cart[idx].qty = Math.min(cart[idx].qty + amount, product.stock);
  } else {
    cart.push({ productId: id, qty: Math.min(amount, product.stock) });
  }
  saveGuestCart(cart);
  showToast(`🛒 "${product.name}" đã được thêm vào giỏ hàng!`, 'success');
  return true;
}

async function removeFromCart(productId) {
  const id = Number(productId);
  if (isLoggedIn()) {
    try {
      const data = await apiFetch(`/cart/items/${id}`, { method: 'DELETE' });
      applyServerCart(data);
    } catch (err) {
      showToast(err.message || 'Không thể xóa sản phẩm.', 'error');
    }
    return;
  }
  const cart = getGuestCart().filter((item) => Number(item.productId) !== id);
  saveGuestCart(cart);
}

async function updateCartQty(productId, delta) {
  const id = Number(productId);
  if (isLoggedIn()) {
    try {
      const data = await apiFetch(`/cart/items/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ delta: Number(delta) }),
      });
      applyServerCart(data);
    } catch (err) {
      showToast(err.message || 'Không thể cập nhật số lượng.', 'error');
    }
    return;
  }

  const cart = getGuestCart();
  const idx = cart.findIndex((item) => Number(item.productId) === id);
  if (idx === -1) return;
  const product = PRODUCT_CACHE.get(id);
  const maxStock = product ? product.stock : 99;
  cart[idx].qty = Math.max(1, Math.min(cart[idx].qty + Number(delta), maxStock));
  saveGuestCart(cart);
}

function getCartItems() {
  if (isLoggedIn()) return _serverCart.items;
  return getGuestCart()
    .map((item) => ({
      ...item,
      product: PRODUCT_CACHE.get(Number(item.productId)) || null,
    }))
    .filter((item) => item.product);
}

function getCartSubtotal() {
  return getCartItems().reduce((sum, item) => sum + item.product.price * item.qty, 0);
}

function getCartCount() {
  if (isLoggedIn()) return _serverCart.count;
  return getGuestCart().reduce((sum, item) => sum + Number(item.qty || 0), 0);
}

async function clearCart() {
  if (isLoggedIn()) {
    try {
      const data = await apiFetch('/cart', { method: 'DELETE' });
      applyServerCart(data);
    } catch {
      resetClientSessionCache();
      updateCartBadge();
    }
    return;
  }
  localStorage.removeItem(CART_KEY);
  updateCartBadge();
}

// ---- Danh sách yêu thích (Wishlist) ----
function getWishlist() {
  if (isLoggedIn()) return [..._serverWishlistIds];
  try {
    return (JSON.parse(localStorage.getItem(WISHLIST_KEY)) || []).map(Number);
  } catch {
    return [];
  }
}

async function toggleWishlist(productId) {
  const id = Number(productId);
  if (isLoggedIn()) {
    try {
      const data = await apiFetch(`/wishlist/${id}/toggle`, { method: 'POST' });
      if (data.wishlisted) {
        _serverWishlistIds.add(id);
        const product = PRODUCT_CACHE.get(id);
        showToast(
          `💖 Đã lưu ${product ? `"${product.name}"` : 'sản phẩm'} vào danh sách yêu thích!`,
          'success'
        );
      } else {
        _serverWishlistIds.delete(id);
      }
      return Boolean(data.wishlisted);
    } catch (err) {
      showToast(err.message || 'Không thể cập nhật yêu thích.', 'error');
      return _serverWishlistIds.has(id);
    }
  }

  const list = getWishlist();
  const idx = list.indexOf(id);
  if (idx > -1) {
    list.splice(idx, 1);
  } else {
    list.push(id);
    const product = PRODUCT_CACHE.get(id);
    if (product) showToast(`💖 Đã lưu "${product.name}" vào danh sách yêu thích!`, 'success');
  }
  localStorage.setItem(WISHLIST_KEY, JSON.stringify(list));
  return idx === -1;
}

function isWishlisted(productId) {
  const id = Number(productId);
  if (isLoggedIn()) return _serverWishlistIds.has(id);
  return getWishlist().includes(id);
}

// ---- Cập nhật Badge Giỏ hàng ----
function updateCartBadge() {
  const count = getCartCount();
  document.querySelectorAll('.cart-badge').forEach((badge) => {
    badge.textContent = count;
    badge.classList.toggle('visible', count > 0);
  });
}

// ---- Mã giảm giá (kiểm tra thật trên SQL Server) ----
function getActivePromo() {
  try {
    return JSON.parse(sessionStorage.getItem(PROMO_KEY)) || null;
  } catch {
    return null;
  }
}

function setActivePromo(promo) {
  if (promo) sessionStorage.setItem(PROMO_KEY, JSON.stringify(promo));
  else sessionStorage.removeItem(PROMO_KEY);
}

async function checkAndApplyPromo(codeStr) {
  const code = String(codeStr || '').trim();
  if (!code) {
    return { valid: false, message: 'Vui lòng nhập mã giảm giá!' };
  }
  try {
    const result = await apiFetch('/promo/validate', {
      method: 'POST',
      body: JSON.stringify({ code, subtotal: getCartSubtotal() }),
    });
    if (result.valid) {
      setActivePromo({
        code: result.code,
        discount: result.discount,
        label: result.label,
      });
      return { valid: true, message: `Áp dụng thành công: ${result.label}` };
    }
    setActivePromo(null);
    return { valid: false, message: result.message || 'Mã giảm giá không hợp lệ!' };
  } catch (err) {
    return { valid: false, message: err.message || 'Không kiểm tra được mã giảm giá.' };
  }
}

function getCartDiscountAmount() {
  const promo = getActivePromo();
  if (!promo) return 0;
  return Math.round(getCartSubtotal() * (promo.discount / 100));
}

function getCartFinalTotal() {
  return Math.max(0, getCartSubtotal() - getCartDiscountAmount());
}