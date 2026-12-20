const express = require('express');
const { sql, getPool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { attachProductRelations } = require('./products.routes');

const router = express.Router();
router.use(requireAuth);

// GET /api/wishlist
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .query(`
        SELECT p.*, c.name AS category_name, c.slug AS category_slug
        FROM dbo.wishlists w
        JOIN dbo.products p ON p.id = w.product_id AND p.is_active = 1
        JOIN dbo.categories c ON c.id = p.category_id
        WHERE w.user_id = @userId
        ORDER BY w.created_at DESC
      `);
    const items = await attachProductRelations(result.recordset);
    res.json({ ids: items.map((i) => i.id), items });
  } catch (err) {
    next(err);
  }
});

// POST /api/wishlist/:productId/toggle
router.post('/:productId/toggle', async (req, res, next) => {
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
      .query('SELECT 1 AS found FROM dbo.wishlists WHERE user_id = @userId AND product_id = @productId');

    if (exRes.recordset.length > 0) {
      await pool
        .request()
        .input('userId', sql.Int, req.user.id)
        .input('productId', sql.Int, productId)
        .query('DELETE FROM dbo.wishlists WHERE user_id = @userId AND product_id = @productId');
      return res.json({ productId, wishlisted: false });
    }

    const prodRes = await pool
      .request()
      .input('productId', sql.Int, productId)
      .query('SELECT id FROM dbo.products WHERE id = @productId AND is_active = 1');

    if (!prodRes.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm.' });
    }

    await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .input('productId', sql.Int, productId)
      .query('INSERT INTO dbo.wishlists (user_id, product_id) VALUES (@userId, @productId)');

    res.json({ productId, wishlisted: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;