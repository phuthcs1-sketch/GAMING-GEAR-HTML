// =========================================
// GEARNEXUS — Shop Page Logic (Connected to API)
// =========================================

const PAGE_SIZE = typeof CONFIG !== 'undefined' ? CONFIG.shop.pageSize : 9;
const MAX_PRICE_LIMIT = typeof CONFIG !== 'undefined' ? CONFIG.shop.maxPriceFilter : 5000000;

const CATEGORY_TO_PILL = {
  keyboard: 'Keyboard',
  'bàn phím': 'Keyboard',
  mouse: 'Mouse',
  chuột: 'Mouse',
  audio: 'Audio',
  'tai nghe': 'Audio',
};

let state = {
  search: '',
  categories: [],
  conditions: [],
  maxPrice: MAX_PRICE_LIMIT,
  sort: typeof CONFIG !== 'undefined' ? CONFIG.shop.defaultSort : 'newest',
  activePill: 'All',
  page: 1,
};

let requestSeq = 0;

function debounce(fn, delay = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function updateRangeTrack(slider, value) {
  if (!slider) return;
  const pct = (value / MAX_PRICE_LIMIT) * 100;
  slider.style.background = `linear-gradient(to right, var(--primary) 0%, var(--primary) ${pct}%, #E5E7EB ${pct}%)`;
}

function buildQueryParams() {
  const params = new URLSearchParams();
  params.set('page', state.page);
  params.set('limit', PAGE_SIZE);
  params.set('sort', state.sort);
  params.set('maxPrice', state.maxPrice);

  if (state.search.trim()) params.set('search', state.search.trim());

  if (state.activePill !== 'All') {
    params.set('category', state.activePill);
  } else if (state.categories.length > 0) {
    params.set('category', state.categories.join(','));
  }

  if (state.conditions.length > 0) {
    params.set('condition', state.conditions.join(','));
  }

  return params.toString();
}

async function render(append = false) {
  const grid = document.getElementById('products-grid');
  const countEl = document.getElementById('result-count');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  const loadMoreBtn = document.getElementById('load-more-btn');
  if (!grid || !countEl) return;

  const seq = ++requestSeq;

  if (!append) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1; padding:40px 20px;">
        <div class="empty-state-icon">⚡</div>
        <h3>Đang tải trang bị từ máy chủ...</h3>
      </div>
    `;
    if (loadMoreWrap) loadMoreWrap.style.display = 'none';
  } else if (loadMoreBtn) {
    loadMoreBtn.disabled = true;
    loadMoreBtn.textContent = 'Đang tải...';
  }

  try {
    const data = await apiFetch(`/products?${buildQueryParams()}`);
    if (seq !== requestSeq) return; // Bỏ qua phản hồi cũ nếu người dùng đã lọc tiếp

    const items = data.items || [];
    const pagination = data.pagination || { total: items.length, hasMore: false };
    cacheProducts(items);

    countEl.textContent = `${pagination.total} trang bị`;

    if (!append && items.length === 0) {
      grid.innerHTML = `
        <div class="no-results" style="grid-column:1/-1; text-align:center; padding: 40px 20px;">
          <div class="no-results-emoji" style="font-size:3rem; margin-bottom:12px;">🔍</div>
          <h3>Không tìm thấy trang bị phù hợp</h3>
          <p>Hãy thử thay đổi tiêu chí bộ lọc hoặc từ khóa tìm kiếm của bạn.</p>
          <button class="btn btn-secondary" style="margin-top:16px" onclick="resetAll()">Xóa bộ lọc</button>
        </div>
      `;
      if (loadMoreWrap) loadMoreWrap.style.display = 'none';
      return;
    }

    const html = items.map(renderProductCard).join('');
    if (append) grid.insertAdjacentHTML('beforeend', html);
    else grid.innerHTML = html;

    if (loadMoreWrap) loadMoreWrap.style.display = pagination.hasMore ? 'block' : 'none';
    setTimeout(initScrollReveal, 50);
  } catch (err) {
    if (seq !== requestSeq) return;
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1; padding:40px 20px;">
        <div class="empty-state-icon">⚠️</div>
        <h3>Không kết nối được máy chủ</h3>
        <p>${escapeHtml(err.message)}</p>
        <button class="btn btn-secondary" style="margin-top:16px" onclick="render(false)">Thử lại</button>
      </div>
    `;
    if (loadMoreWrap) loadMoreWrap.style.display = 'none';
  } finally {
    if (loadMoreBtn) {
      loadMoreBtn.disabled = false;
      loadMoreBtn.textContent = 'Tải thêm trang bị';
    }
  }
}

function resetAll() {
  state.search = '';
  state.categories = [];
  state.conditions = [];
  state.maxPrice = MAX_PRICE_LIMIT;
  state.sort = 'newest';
  state.activePill = 'All';
  state.page = 1;

  const searchInput = document.getElementById('search-input');
  const sortSelect = document.getElementById('sort-select');
  const priceRange = document.getElementById('price-range');
  const priceVal = document.getElementById('price-range-val');

  if (searchInput) searchInput.value = '';
  if (sortSelect) sortSelect.value = 'newest';
  if (priceRange) {
    priceRange.value = MAX_PRICE_LIMIT;
    updateRangeTrack(priceRange, MAX_PRICE_LIMIT);
  }
  if (priceVal) priceVal.textContent = MAX_PRICE_LIMIT.toLocaleString('vi-VN') + ' đ';

  document
    .querySelectorAll('input[name="cat"], input[name="cond"], input[name="cat-m"], input[name="cond-m"]')
    .forEach((cb) => (cb.checked = false));
  document.querySelectorAll('.cat-pill').forEach((p) => p.classList.toggle('active', p.dataset.cat === 'All'));

  render(false);
}

document.addEventListener('DOMContentLoaded', async () => {
  await ensureAppReady();

  // Đọc tham số ?cat= (hỗ trợ cả tiếng Anh và tiếng Việt)
  const params = new URLSearchParams(window.location.search);
  const urlCat = params.get('cat');
  if (urlCat) {
    const mapped = CATEGORY_TO_PILL[urlCat.trim().toLowerCase()] || urlCat.trim();
    state.activePill = mapped;
    document.querySelectorAll('.cat-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.cat === mapped);
    });
  }

  const priceRange = document.getElementById('price-range');
  const priceVal = document.getElementById('price-range-val');
  updateRangeTrack(priceRange, state.maxPrice);

  render(false);

  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    const onSearch = debounce(() => {
      state.search = searchInput.value;
      state.page = 1;
      render(false);
    }, 250);
    searchInput.addEventListener('input', onSearch);
  }

  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.sort = e.target.value;
      state.page = 1;
      render(false);
    });
  }

  if (priceRange && priceVal) {
    const onPriceFetch = debounce(() => {
      state.page = 1;
      render(false);
    }, 200);
    priceRange.addEventListener('input', () => {
      state.maxPrice = parseInt(priceRange.value, 10);
      priceVal.textContent = state.maxPrice.toLocaleString('vi-VN') + ' đ';
      updateRangeTrack(priceRange, state.maxPrice);
      onPriceFetch();
    });
  }

  document.querySelectorAll('input[name="cat"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      state.categories = [...document.querySelectorAll('input[name="cat"]:checked')].map((c) => c.value);
      state.activePill = 'All';
      document.querySelectorAll('.cat-pill').forEach((p) => p.classList.toggle('active', p.dataset.cat === 'All'));
      state.page = 1;
      render(false);
    });
  });

  document.querySelectorAll('input[name="cond"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      state.conditions = [...document.querySelectorAll('input[name="cond"]:checked')].map((c) => c.value);
      state.page = 1;
      render(false);
    });
  });

  document.querySelectorAll('.cat-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.activePill = pill.dataset.cat;
      state.categories = [];
      document
        .querySelectorAll('input[name="cat"], input[name="cat-m"]')
        .forEach((cb) => (cb.checked = false));
      document.querySelectorAll('.cat-pill').forEach((p) => p.classList.toggle('active', p === pill));
      state.page = 1;
      render(false);
    });
  });

  const loadMoreBtn = document.getElementById('load-more-btn');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      state.page++;
      render(true);
    });
  }

  const resetFiltersBtn = document.getElementById('reset-filters-btn');
  if (resetFiltersBtn) resetFiltersBtn.addEventListener('click', resetAll);

  const filterToggle = document.getElementById('filter-toggle-btn');
  const filterSheet = document.getElementById('filter-sheet');
  const filterOverlay = document.getElementById('filter-overlay');

  if (filterToggle && filterSheet && filterOverlay) {
    const closeSheet = () => {
      filterSheet.classList.remove('open');
      filterOverlay.classList.remove('visible');
    };

    filterToggle.addEventListener('click', () => {
      filterSheet.classList.add('open');
      filterOverlay.classList.add('visible');
    });
    filterOverlay.addEventListener('click', closeSheet);
    document.getElementById('close-filter-sheet')?.addEventListener('click', closeSheet);

    document.getElementById('apply-filter-btn')?.addEventListener('click', () => {
      state.categories = [...document.querySelectorAll('input[name="cat-m"]:checked')].map((c) => c.value);
      state.conditions = [...document.querySelectorAll('input[name="cond-m"]:checked')].map((c) => c.value);
      if (state.categories.length > 0) {
        state.activePill = 'All';
        document.querySelectorAll('.cat-pill').forEach((p) => p.classList.toggle('active', p.dataset.cat === 'All'));
      }
      state.page = 1;
      closeSheet();
      render(false);
    });
  }
});