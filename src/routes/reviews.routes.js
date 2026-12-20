const express = require('express');
const { sql, getPool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// POST /api/products/:id/reviews
router.post('/:id/reviews', requireAuth, async (req, res, next) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  let activeTx = false;

  try {
    const productId = parseInt(req.params.id, 10);
    const rating = parseInt(req.body.rating, 10);
    const comment = String(req.body.comment || '').trim() || null;

    if (!Number.isInteger(productId)) {
      return res.status(400).json({ message: 'ID sản phẩm không hợp lệ.' });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: 'Điểm đánh giá phải từ 1 đến 5 sao.' });
    }

    await tx.begin();
    activeTx = true;

    const prodRes = await new sql.Request(tx)
      .input('productId', sql.Int, productId)
      .query('SELECT id FROM dbo.products WHERE id = @productId AND is_active = 1');

    if (!prodRes.recordset[0]) {
      await tx.rollback();
      activeTx = false;
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm.' });
    }

    await new sql.Request(tx)
      .input('productId', sql.Int, productId)
      .input('userId', sql.Int, req.user.id)
      .input('rating', sql.TinyInt, rating)
      .input('comment', sql.NVarChar(sql.MAX), comment)
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.reviews WHERE product_id = @productId AND user_id = @userId)
          UPDATE dbo.reviews
          SET rating = @rating, comment = @comment, created_at = SYSDATETIME()
          WHERE product_id = @productId AND user_id = @userId;
        ELSE
          INSERT INTO dbo.reviews (product_id, user_id, rating, comment)
          VALUES (@productId, @userId, @rating, @comment);
      `);

    const statsRes = await new sql.Request(tx)
      .input('productId', sql.Int, productId)
      .query(`
        SELECT ROUND(AVG(CAST(rating AS DECIMAL(3,2))), 1) AS avgRating,
               COUNT(*) AS cnt
        FROM dbo.reviews
        WHERE product_id = @productId
      `);

    const stats = statsRes.recordset[0];
    await new sql.Request(tx)
      .input('avgRating', sql.Decimal(2, 1), stats.avgRating || 0)
      .input('cnt', sql.Int, stats.cnt || 0)
      .input('productId', sql.Int, productId)
      .query(`
        UPDATE dbo.products
        SET rating_avg = @avgRating, review_count = @cnt, updated_at = SYSDATETIME()
        WHERE id = @productId
      `);

    await tx.commit();
    activeTx = false;
    res.status(201).json({
      message: 'Đã lưu đánh giá sản phẩm.',
      rating: Number(stats.avgRating),
      reviews: Number(stats.cnt),
    });
  } catch (err) {
    if (activeTx) await tx.rollback().catch(() => {});
    next(err);
  }
});

module.exports = router;