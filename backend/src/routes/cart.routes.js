const express = require('express');
const { sql, getPool, getStoreSettings } = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

async function buildCartResponse(userId) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`
      SELECT ci.product_id AS productId, ci.quantity AS qty,
             p.name, p.price, p.original_price AS originalPrice,
             p.product_condition AS [condition], p.stock,
             (SELECT TOP 1 pi.image_url FROM dbo.product_images pi
              WHERE pi.product_id = p.id
              ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.id ASC) AS imageUrl
      FROM dbo.cart_items ci
      JOIN dbo.products p ON p.id = ci.product_id AND p.is_active = 1
      WHERE ci.user_id = @userId
      ORDER BY ci.updated_at DESC
    `);

  const items = result.recordset.map((r) => ({
    productId: r.productId,
    qty: r.qty,
    product: {
      id: r.productId,
      name: r.name,
      price: Number(r.price),
      originalPrice: Number(r.originalPrice),
      condition: r.condition,
      stock: Number(r.stock),
      images: r.imageUrl ? [r.imageUrl] : [],
    },
  }));

  const shipping = await getStoreSettings(pool);
  const subtotal = items.reduce((s, i) => s + i.product.price * i.qty, 0);
  const count = items.reduce((s, i) => s + i.qty, 0);
  const shippingFee = subtotal === 0 || subtotal >= shipping.freeThreshold ? 0 : shipping.defaultFee;

  return {
    items,
    count,
    subtotal,
    shippingFee,
    freeThreshold: shipping.freeThreshold,
  };
}

// GET /api/cart
router.get('/', async (req, res, next) => {
  try {
    res.json(await buildCartResponse(req.user.id));
  } catch (err) {
    next(err);
  }
});

// POST /api/cart/items  { productId, qty }
router.post('/items', async (req, res, next) => {
  try {
    const productId = parseInt(req.body.productId, 10);
    const qty = parseInt(req.body.qty ?? 1, 10);
    if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ message: 'Thông tin sản phẩm hoặc số lượng không hợp lệ.' });
    }

    const pool = await getPool();
    const prodRes = await pool
      .request()
      .input('productId', sql.Int, productId)
      .query('SELECT id, stock FROM dbo.products WHERE id = @productId AND is_active = 1');

    const product = prodRes.recordset[0];
    if (!product) return res.status(404).json({ message: 'Không tìm thấy sản phẩm.' });
    if (product.stock < 1) return res.status(400).json({ message: 'Sản phẩm đã hết hàng.' });

    const exRes = await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .input('productId', sql.Int, productId)
      .query('SELECT quantity FROM dbo.cart_items WHERE user_id = @userId AND product_id = @productId');

    const currentQty = exRes.recordset[0] ? exRes.recordset[0].quantity : 0;
    const newQty = Math.min(currentQty + qty, product.stock);

    await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .input('productId', sql.Int, productId)
      .input('qty', sql.Int, newQty)
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.cart_items WHERE user_id = @userId AND product_id = @productId)
          UPDATE dbo.cart_items
          SET quantity = @qty, updated_at = SYSDATETIME()
          WHERE user_id = @userId AND product_id = @productId;
        ELSE
          INSERT INTO dbo.cart_items (user_id, product_id, quantity)
          VALUES (@userId, @productId, @qty);
      `);

    res.json(await buildCartResponse(req.user.id));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/cart/items/:productId  { qty } hoặc { delta }
router.patch('/items/:productId', async (req, res, next) => {
  try {
    const productId = parseInt(req.params.productId, 10);
    if (!Number.isInteger(productId)) {
      return res.status(400).json({ message: 'ID sản phẩm không hợp lệ.' });
    }

    const pool = await getPool();
    const exRes = await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .input('productId', sql.Int, productId)
      .query(`
        SELECT ci.quantity, p.stock
        FROM dbo.cart_items ci
        JOIN dbo.products p ON p.id = ci.product_id
        WHERE ci.user_id = @userId AND ci.product_id = @productId
      `);

    const existing = exRes.recordset[0];
    if (!existing) {
      return res.status(404).json({ message: 'Sản phẩm không có trong giỏ hàng.' });
    }

    const target = req.body.delta !== undefined
      ? existing.quantity + Number(req.body.delta)
      : Number(req.body.qty);

    if (!Number.isFinite(target)) {
      return res.status(400).json({ message: 'Số lượng không hợp lệ.' });
    }
    const clamped = Math.max(1, Math.min(Math.floor(target), existing.stock));

    await pool
      .request()
      .input('qty', sql.Int, clamped)
      .input('userId', sql.Int, req.user.id)
      .input('productId', sql.Int, productId)
      .query(`
        UPDATE dbo.cart_items
        SET quantity = @qty, updated_at = SYSDATETIME()
        WHERE user_id = @userId AND product_id = @productId
      `);

    res.json(await buildCartResponse(req.user.id));
  } catch (err) {
    next(err);
  }
});

// POST /api/cart/sync  (đồng bộ giỏ localStorage lên DB ngay sau khi đăng nhập)
router.post('/sync', async (req, res, next) => {
  try {
    const guestItems = Array.isArray(req.body.items) ? req.body.items : [];
    const pool = await getPool();

    for (const item of guestItems) {
      const productId = parseInt(item.productId, 10);
      const qty = parseInt(item.qty, 10);
      if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty < 1) continue;

      const prodRes = await pool
        .request()
        .input('productId', sql.Int, productId)
        .query('SELECT stock FROM dbo.products WHERE id = @productId AND is_active = 1');

      const product = prodRes.recordset[0];
      if (!product || product.stock < 1) continue;

      const exRes = await pool
        .request()
        .input('userId', sql.Int, req.user.id)
        .input('productId', sql.Int, productId)
        .query('SELECT quantity FROM dbo.cart_items WHERE user_id = @userId AND product_id = @productId');

      const currentQty = exRes.recordset[0] ? exRes.recordset[0].quantity : 0;
      const merged = Math.min(currentQty + qty, product.stock);

      await pool
        .request()
        .input('userId', sql.Int, req.user.id)
        .input('productId', sql.Int, productId)
        .input('qty', sql.Int, merged)
        .query(`
          IF EXISTS (SELECT 1 FROM dbo.cart_items WHERE user_id = @userId AND product_id = @productId)
            UPDATE dbo.cart_items
            SET quantity = @qty, updated_at = SYSDATETIME()
            WHERE user_id = @userId AND product_id = @productId;
          ELSE
            INSERT INTO dbo.cart_items (user_id, product_id, quantity)
            VALUES (@userId, @productId, @qty);
        `);
    }

    res.json(await buildCartResponse(req.user.id));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/cart
router.delete('/', async (req, res, next) => {
  try {
    const pool = await getPool();
    await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .query('DELETE FROM dbo.cart_items WHERE user_id = @userId');
    res.json(await buildCartResponse(req.user.id));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/cart/items/:productId
router.delete('/items/:productId', async (req, res, next) => {
  try {
    const productId = parseInt(req.params.productId, 10);
    if (!Number.isInteger(productId)) {
      return res.status(400).json({ message: 'ID sản phẩm không hợp lệ.' });
    }
    const pool = await getPool();
    await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .input('productId', sql.Int, productId)
      .query('DELETE FROM dbo.cart_items WHERE user_id = @userId AND product_id = @productId');
    res.json(await buildCartResponse(req.user.id));
  } catch (err) {
    next(err);
  }
});

module.exports = router;