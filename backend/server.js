require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const { getPool } = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const { router: productRoutes } = require('./routes/products.routes');
const reviewRoutes = require('./routes/reviews.routes');
const promoRoutes = require('./routes/promo.routes');
const cartRoutes = require('./routes/cart.routes');
const wishlistRoutes = require('./routes/wishlist.routes');
const orderRoutes = require('./routes/orders.routes');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json());

// Kiểm tra kết nối API & SQL Server
app.get('/api/health', async (_req, res) => {
  try {
    const pool = await getPool();
    await pool.request().query('SELECT 1 AS ok');
    res.json({ status: 'ok', database: 'connected', service: 'GearNexus API' });
  } catch (err) {
    res.status(500).json({ status: 'error', database: 'disconnected', message: err.message });
  }
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/products', reviewRoutes);
app.use('/api/promo', promoRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/orders', orderRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ message: 'Không tìm thấy endpoint API.' });
});

// Chỉ phục vụ các thư mục frontend và *.html (chặn truy cập backend/ và database/)
const rootDir = path.resolve(__dirname, '../..');
app.use('/assets', express.static(path.join(rootDir, 'assets')));
app.use('/css', express.static(path.join(rootDir, 'css')));
app.use('/js', express.static(path.join(rootDir, 'js')));

const ALLOWED_PAGES = new Set(['index', 'shop', 'product', 'cart', 'about', 'login', 'register']);

app.get('/', (_req, res) => {
  res.sendFile(path.join(rootDir, 'index.html'));
});

app.get('/:page.html', (req, res, next) => {
  if (!ALLOWED_PAGES.has(req.params.page)) return next();
  res.sendFile(path.join(rootDir, `${req.params.page}.html`));
});

// Xử lý lỗi tập trung
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ message: 'Đã xảy ra lỗi phía máy chủ.' });
});

app.listen(PORT, () => {
  console.log(`GearNexus running at http://localhost:${PORT}`);
});
