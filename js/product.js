// =========================================
// GEARNEXUS — Product Detail & Reviews (Connected to API)
// =========================================

let currentProduct = null;
let currentQty = 1;

function renderReviewsBlock(reviewsList = []) {
  const loggedIn = isLoggedIn();
  const listHtml = reviewsList.length
    ? reviewsList
        .map((r) => {
          const dateStr = r.createdAt
            ? new Date(r.createdAt).toLocaleDateString('vi-VN')
            : '';
          return `
            <div class="review-card">
              <div class="review-head">
                <strong>${escapeHtml(r.authorName)}</strong>
                <span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
              </div>
              ${dateStr ? `<div class="review-date">${dateStr}</div>` : ''}
              ${r.comment ? `<p class="review-comment">${escapeHtml(r.comment)}</p>` : ''}
            </div>
          `;
        })
        .join('')
    : '<p style="color:var(--text-muted);font-size:0.9rem">Chưa có đánh giá nào được gửi trực tuyến. Hãy là người đầu tiên chia sẻ trải nghiệm!</p>';

  const formHtml = loggedIn
    ? `
      <form id="review-form" class="review-form" onsubmit="handleReviewSubmit(event)">
        <div class="form-group">
          <label class="form-label" for="review-rating">Chọn số sao</label>
          <select id="review-rating" class="form-input" style="max-width:220px">
            <option value="5">5 ★ — Tuyệt vời</option>
            <option value="4">4 ★ — Rất tốt</option>
            <option value="3">3 ★ — Ổn</option>
            <option value="2">2 ★ — Chưa hài lòng</option>
            <option value="1">1 ★ — Tệ</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="review-comment">Nhận xét của bạn</label>
          <textarea id="review-comment" class="form-input" rows="3" placeholder="Chia sẻ cảm nhận về độ hoàn thiện, switch, cảm biến..."></textarea>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" id="review-submit-btn">Gửi đánh giá</button>
      </form>
    `
    : `
      <p style="font-size:0.88rem;color:var(--text-muted);margin-bottom:16px">
        Vui lòng <a href="login.html" style="color:var(--primary);font-weight:600">đăng nhập</a> để gửi đánh giá cho sản phẩm này.
      </p>
    `;

  return `
    <div class="reviews-section">
      <div class="divider" style="margin:40px 0 28px"></div>
      <h2 style="margin-bottom:18px">Đánh giá sản phẩm</h2>
      ${formHtml}
      <div class="reviews-list">${listHtml}</div>
    </div>
  `;
}

function renderProductPage(product, related = [], reviewsList = []) {
  currentProduct = product;
  currentQty = product.stock > 0 ? 1 : 0;

  const discount = getDiscountPercent(product.price, product.originalPrice);
  const condClass = getConditionClass(product.condition);
  const displayCondition = getDisplayCondition(product.condition);
  const safeName = escapeHtml(product.name);
  const images = product.images && product.images.length
    ? product.images
    : [`https://picsum.photos/seed/gear${product.id}/600/600`];
  const categorySlug = product.categorySlug || product.category;

  document.title = `${product.name} – GearNexus`;

  document.getElementById('product-container').innerHTML = `
    <div class="breadcrumb" style="margin-bottom:24px">
      <a href="index.html">Trang chủ</a>
      <span class="sep">/</span>
      <a href="shop.html">Kho vũ khí</a>
      <span class="sep">/</span>
      <a href="shop.html?cat=${encodeURIComponent(categorySlug)}">${getCategoryEmoji(product.category)} ${escapeHtml(product.category)}</a>
      <span class="sep">/</span>
      <span style="color:var(--text)">${safeName}</span>
    </div>

    <div class="product-layout">
      <div>
        <div class="gallery-main">
          <img id="main-img" src="${escapeHtml(images[0])}" alt="${safeName}"
            onerror="this.src='https://picsum.photos/seed/gear${product.id}/600/600'">
        </div>
        ${
          images.length > 1
            ? `<div class="gallery-thumbs">
                ${images
                  .map(
                    (img, i) => `
                  <div class="gallery-thumb ${i === 0 ? 'active' : ''}" onclick="switchImageByIndex(${i}, this)">
                    <img src="${escapeHtml(img)}" alt="Góc nhìn ${i + 1}"
                      onerror="this.src='https://picsum.photos/seed/gear${product.id}v${i}/300/300'">
                  </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>

      <div>
        <div class="product-category">${getCategoryEmoji(product.category)} ${escapeHtml(product.category)}</div>
        <h1 class="product-title">${safeName}</h1>

        <div class="product-rating-row">
          <span class="stars">${'★'.repeat(Math.round(product.rating || 0))}</span>
          <span style="font-weight:600">${product.rating}</span>
          <span style="color:var(--text-muted)">(${product.reviews} đánh giá thực tế)</span>
        </div>

        <div class="product-price-row">
          <span class="product-price-main">${formatPrice(product.price)}</span>
          <span class="product-price-orig">${formatPrice(product.originalPrice)}</span>
          ${discount > 0 ? `<span class="product-save">Tiết kiệm ${discount}%</span>` : ''}
        </div>

        <div class="product-meta">
          <span class="badge ${condClass}">${escapeHtml(displayCondition)}</span>
          ${
            product.stock === 0
              ? '<span class="badge badge-fair">Hết hàng</span>'
              : product.stock <= 2
                ? `<span class="badge badge-fair">Chỉ còn lại ${product.stock} trang bị</span>`
                : ''
          }
        </div>

        <p class="product-desc">${escapeHtml(product.description)}</p>

        <div class="product-stock ${product.stock <= 2 ? 'low' : ''}">
          ${
            product.stock === 0
              ? '❌ Sản phẩm hiện tạm hết hàng.'
              : product.stock <= 2
                ? `⚠️ Vũ khí giới hạn! Chỉ còn đúng ${product.stock} sản phẩm trong kho.`
                : `✅ Sẵn hàng đầy đủ (${product.stock} sản phẩm có sẵn tại chi nhánh)`
          }
        </div>

        <div class="add-row">
          <div class="qty-stepper">
            <button class="qty-btn" id="qty-minus" onclick="changeQty(-1)">−</button>
            <span class="qty-value" id="qty-display">${currentQty}</span>
            <button class="qty-btn" id="qty-plus" onclick="changeQty(1)">+</button>
          </div>
          <button
            class="btn btn-primary"
            id="add-to-cart-btn"
            ${product.stock === 0 ? 'disabled' : ''}
            onclick="handleAddToCart()"
          >
            ${product.stock === 0 ? 'Tạm hết hàng' : '🛒 Thêm vào giỏ hàng'}
          </button>
          <button class="btn btn-secondary" id="wishlist-btn" onclick="handleWishlistToggle()" style="padding:10px 14px">
            ${isWishlisted(product.id) ? '♥' : '♡'}
          </button>
        </div>

        <div class="tags-wrap" style="margin-bottom:20px">
          ${(product.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}
        </div>

        <div class="divider"></div>

        <div class="product-info-list">
          <div class="product-info-item"><span>📦</span> Đóng gói chống sốc chuyên nghiệp, giao hàng siêu tốc trong ${escapeHtml(CONFIG.shipping.estimatedDays)} ngày làm việc.</div>
          <div class="product-info-item"><span>↩️</span> Đổi mới 1 đổi 1 trong vòng 7 ngày đầu tiên nếu phát sinh lỗi kỹ thuật phần cứng.</div>
          <div class="product-info-item"><span>💬</span> Cần tư vấn tối ưu cấu hình? Liên hệ qua Zalo Hotline hoặc kênh Cộng đồng.</div>
        </div>
      </div>
    </div>

    <div id="reviews-wrapper">${renderReviewsBlock(reviewsList)}</div>
  `;

  const relSection = document.getElementById('related-section');
  if (related.length > 0) {
    relSection.style.display = 'block';
    document.getElementById('related-grid').innerHTML = related.map(renderProductCard).join('');
    setTimeout(initScrollReveal, 50);
  } else {
    relSection.style.display = 'none';
  }

  updateQtyButtons();
}

function switchImageByIndex(index, thumbEl) {
  if (!currentProduct || !currentProduct.images || !currentProduct.images[index]) return;
  const mainImg = document.getElementById('main-img');
  mainImg.style.opacity = '0';
  setTimeout(() => {
    mainImg.src = currentProduct.images[index];
    mainImg.style.opacity = '1';
  }, 150);
  document.querySelectorAll('.gallery-thumb').forEach((t) => t.classList.remove('active'));
  thumbEl.classList.add('active');
}

function changeQty(delta) {
  if (!currentProduct || currentProduct.stock <= 0) return;
  currentQty = Math.max(1, Math.min(currentQty + delta, currentProduct.stock));
  document.getElementById('qty-display').textContent = currentQty;
  updateQtyButtons();
}

function updateQtyButtons() {
  if (!currentProduct) return;
  const minus = document.getElementById('qty-minus');
  const plus = document.getElementById('qty-plus');
  if (minus) minus.disabled = currentProduct.stock <= 0 || currentQty <= 1;
  if (plus) plus.disabled = currentProduct.stock <= 0 || currentQty >= currentProduct.stock;
}

async function handleAddToCart() {
  if (!currentProduct || currentProduct.stock <= 0) return;
  const btn = document.getElementById('add-to-cart-btn');
  if (btn) btn.disabled = true;
  try {
    await addToCart(currentProduct.id, currentQty);
  } finally {
    if (btn && currentProduct.stock > 0) btn.disabled = false;
  }
}

async function handleWishlistToggle() {
  if (!currentProduct) return;
  const btn = document.getElementById('wishlist-btn');
  if (btn) btn.disabled = true;
  try {
    const added = await toggleWishlist(currentProduct.id);
    if (btn) btn.textContent = added ? '♥' : '♡';
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleReviewSubmit(event) {
  event.preventDefault();
  if (!currentProduct) return;
  const btn = document.getElementById('review-submit-btn');
  const rating = Number(document.getElementById('review-rating').value);
  const comment = document.getElementById('review-comment').value.trim();

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang gửi...';
  }

  try {
    await apiFetch(`/products/${currentProduct.id}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    });
    showToast('Đã lưu đánh giá của bạn!', 'success');
    const refreshed = await apiFetch(`/products/${currentProduct.id}`);
    cacheProducts([refreshed.product, ...(refreshed.related || [])]);
    renderProductPage(refreshed.product, refreshed.related || [], refreshed.reviewsList || []);
  } catch (err) {
    showToast(err.message || 'Không gửi được đánh giá.', 'error');
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Gửi đánh giá';
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await ensureAppReady();

  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    document.getElementById('product-container').innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">😢</div>
        <h3>Không tìm thấy trang bị</h3>
        <p>Thiếu mã sản phẩm trên đường dẫn.</p>
        <a href="shop.html" class="btn btn-primary" style="margin-top:16px">Quay lại Cửa hàng</a>
      </div>
    `;
    return;
  }

  try {
    const data = await apiFetch(`/products/${encodeURIComponent(id)}`);
    cacheProducts([data.product, ...(data.related || [])]);
    renderProductPage(data.product, data.related || [], data.reviewsList || []);
  } catch (err) {
    document.getElementById('product-container').innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">😢</div>
        <h3>Không tìm thấy trang bị</h3>
        <p>${escapeHtml(err.message || 'Thiết bị này có thể đã hết hàng hoặc đã bị gỡ khỏi hệ thống kho vũ khí.')}</p>
        <a href="shop.html" class="btn btn-primary" style="margin-top:16px">Quay lại Cửa hàng</a>
      </div>
    `;
  }
});