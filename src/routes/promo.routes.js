const express = require('express');
const { sql, getPool } = require('../config/db');

const router = express.Router();

// POST /api/promo/validate  { code, subtotal }
router.post('/validate', async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const subtotal = Math.max(0, Number(req.body.subtotal || 0));

    if (!code) {
      return res.status(400).json({ valid: false, message: 'Vui lòng nhập mã giảm giá!' });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('code', sql.VarChar(40), code)
      .query('SELECT * FROM dbo.promo_codes WHERE code = @code');

    const promo = result.recordset[0];
    if (!promo) {
      return res.json({ valid: false, message: 'Mã giảm giá không tồn tại!' });
    }
    if (!promo.is_active) {
      return res.json({ valid: false, message: 'Mã giảm giá này đã hết hạn sử dụng!' });
    }
    if (promo.expires_at && new Date(promo.expires_at) < new Date()) {
      return res.json({ valid: false, message: 'Mã giảm giá này đã quá hạn!' });
    }
    if (promo.usage_limit !== null && promo.used_count >= promo.usage_limit) {
      return res.json({ valid: false, message: 'Mã giảm giá đã hết lượt sử dụng!' });
    }
    if (subtotal > 0 && subtotal < promo.min_order_amount) {
      return res.json({
        valid: false,
        message: `Đơn tối thiểu ${promo.min_order_amount.toLocaleString('vi-VN')} đ để dùng mã này!`,
      });
    }

    const discountAmount = Math.round(subtotal * (promo.discount_percent / 100));
    res.json({
      valid: true,
      code: promo.code,
      discount: promo.discount_percent,
      label: promo.label,
      discountAmount,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;