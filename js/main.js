// =========================================
// GEARNEXUS — Global Utilities (main.js)
// =========================================

function initNavbar() {
  const navbar = document.querySelector('.navbar');
  if (!navbar) return;

  const onScroll = () => navbar.classList.toggle('scrolled', window.scrollY > 20);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const current = window.location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.nav-links a, .nav-drawer a').forEach((link) => {
    const href = link.getAttribute('href');
    if (href === current || (current === '' && href === 'index.html')) {
      link.classList.add('active');
    }
  });

  const menuBtn = document.querySelector('.nav-menu-btn');
  const drawer = document.querySelector('.nav-drawer');
  const overlay = document.querySelector('.nav-drawer-overlay');

  if (menuBtn && drawer && overlay) {
    menuBtn.addEventListener('click', () => {
      drawer.classList.add('open');
      overlay.classList.add('visible');
      document.body.style.overflow = 'hidden';
    });

    const closeDrawer = () => {
      drawer.classList.remove('open');
      overlay.classList.remove('visible');
      document.body.style.overflow = '';
    };

    overlay.addEventListener('click', closeDrawer);
    drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeDrawer));
  }
}

function showToast(message, type = 'success') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icon = document.createElement('div');
  icon.className = 'toast-icon';
  icon.textContent = type === 'success' ? '✓' : '✕';

  const text = document.createElement('span');
  text.textContent = message;

  toast.appendChild(icon);
  toast.appendChild(text);
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('hide');
    toast.addEventListener('animationend', () => toast.remove());
  }, 3000);
}

function initScrollReveal() {
  const els = document.querySelectorAll('.reveal:not(.visible)');
  if (!els.length) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.1, rootMargin: '0px 0px -40px 0px' }
  );

  els.forEach((el) => observer.observe(el));
}

function getDisplayCondition(condition) {
  if (condition === 'Like New') return 'Brand New';
  if (condition === 'Good') return 'Refurbished';
  if (condition === 'Fair') return 'Used';
  return condition;
}

function renderProductCard(product) {
  const discount = getDiscountPercent(product.price, product.originalPrice);
  const condClass = getConditionClass(product.condition);
  const wished = isWishlisted(product.id);
  const displayCondition = getDisplayCondition(product.condition);
  const safeName = escapeHtml(product.name);
  const imgUrl = (product.images && product.images[0]) || `https://picsum.photos/seed/gear${product.id}/400/400`;

  return `
    <div class="product-card reveal" data-product-id="${product.id}">
      <div class="card-image-wrap">
        <a href="product.html?id=${product.id}">
          <img
            src="${escapeHtml(imgUrl)}"
            alt="${safeName}"
            loading="lazy"
            onerror="this.src='https://picsum.photos/seed/gear${product.id}/400/400'"
          >
        </a>
        <div class="card-badges">
          <span class="badge ${condClass}">${escapeHtml(displayCondition)}</span>
          ${
            product.stock === 0
              ? '<span class="badge badge-fair">Hết hàng</span>'
              : product.stock === 1
                ? '<span class="badge badge-sold" style="background:rgba(251,146,60,.15);color:var(--orange);border-color:rgba(251,146,60,.25)">Chỉ còn 1!</span>'
                : ''
          }
        </div>
        <button
          class="card-wishlist ${wished ? 'active' : ''}"
          aria-label="Thêm vào mục yêu thích"
          onclick="handleWishlist(event, ${product.id}, this)"
        >
          ${wished ? '♥' : '♡'}
        </button>
        <div class="card-quick-add">
          <button
            class="btn btn-primary btn-sm"
            ${product.stock === 0 ? 'disabled' : ''}
            onclick="addToCart(${product.id}); event.stopPropagation();"
          >
            ${product.stock === 0 ? 'Hết hàng' : '🛒 Thêm vào giỏ'}
          </button>
        </div>
      </div>
      <div class="card-body">
        <span class="card-category">${getCategoryEmoji(product.category)} ${escapeHtml(product.category)}</span>
        <a href="product.html?id=${product.id}" class="card-name">${safeName}</a>
        <div class="card-rating">
          <span class="stars">${'★'.repeat(Math.round(product.rating || 0))}</span>
          <span style="color:var(--text); font-size:0.8rem; font-weight:600">${product.rating}</span>
          <span class="rating-count">(${product.reviews} đánh giá)</span>
        </div>
        <div class="card-price">
          <span class="price-current">${formatPrice(product.price)}</span>
          <span class="price-original">${formatPrice(product.originalPrice)}</span>
          ${discount > 0 ? `<span class="price-discount">-${discount}%</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

async function handleWishlist(event, productId, btn) {
  event.preventDefault();
  event.stopPropagation();
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const added = await toggleWishlist(productId);
    btn.classList.toggle('active', added);
    btn.textContent = added ? '♥' : '♡';
  } finally {
    btn.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initNavbar();
  initScrollReveal();
  updateCartBadge();
  ensureAppReady();
});