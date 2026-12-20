const express = require('express');
const crypto = require('crypto');
const { sql, getPool, bindList, getStoreSettings } = require('../config/db');
const { requireAuth, optionalAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

function generateOrderCode() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GN-${datePart}-${randPart}`;
}

function formatOrder(o, items = []) {
  return {
    id: o.id,
    orderCode: o.order_code,
    userId: o.user_id,
    customerName: o.customer_name,
    customerPhone: o.customer_phone,
    customerEmail: o.customer_email,
    shippingAddress: o.shipping_address,
    note: o.note,
    paymentMethod: o.payment_method,
    promoCode: o.promo_code_snapshot,
    subtotal: Number(o.subtotal),
    discountAmount: Number(o.discount_amount),
    shippingFee: Number(o.shipping_fee),
    totalAmount: Number(o.total_amount),
    status: o.status,
    createdAt: o.created_at,
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id,
      productName: it.product_name_snapshot,
      productImage: it.product_image_snapshot,
      unitPrice: Number(it.unit_price),
      quantity: Number(it.quantity),
      lineTotal: Number(it.line_total),
    })),
  };
}

// POST /api/orders
router.post('/', optionalAuth, async (req, res, next) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  let activeTx = false;

  try {
    const customerName = String(req.body.customerName || req.user?.name || '').trim();
    const customerPhone = String(req.body.customerPhone || '').trim();
    const customerEmail = String(req.body.customerEmail || req.user?.email || '').trim() || null;
    const shippingAddress = String(req.body.shippingAddress || '').trim();
    const note = String(req.body.note || '').trim() || null;
    const paymentMethod = req.body.paymentMethod === 'bank_transfer' ? 'bank_transfer' : 'cod';
    const rawPromo = String(req.body.promoCode || '').trim().toUpperCase();

    if (!customerName || !customerPhone || !shippingAddress) {
      return res.status(400).json({ message: 'Vui lòng nhập đủ tên, số điện thoại và địa chỉ giao hàng.' });
    }

    await tx.begin();
    activeTx = true;

    let requestedItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (!requestedItems.length && req.user) {
      const cartRes = await new sql.Request(tx)
        .input('userId', sql.Int, req.user.id)
        .query('SELECT product_id AS productId, quantity AS qty FROM dbo.cart_items WHERE user_id = @userId');
      requestedItems = cartRes.recordset;
    }

    if (!requestedItems.length) {
      await tx.rollback();
      activeTx = false;
      return res.status(400).json({ message: 'Giỏ hàng đang trống.' });
    }

    // Gộp nếu body gửi trùng productId
    const qtyByProduct = new Map();
    for (const item of requestedItems) {
      const productId = parseInt(item.productId, 10);
      const qty = parseInt(item.qty, 10);
      if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty < 1) {
        await tx.rollback();
        activeTx = false;
        return res.status(400).json({ message: 'Dữ liệu sản phẩm đặt hàng không hợp lệ.' });
      }
      qtyByProduct.set(productId, (qtyByProduct.get(productId) || 0) + qty);
    }

    let subtotal = 0;
    const verifiedItems = [];

    for (const [productId, qty] of qtyByProduct.entries()) {
      const prodRes = await new sql.Request(tx)
        .input('productId', sql.Int, productId)
        .query(`
          SELECT p.id, p.name, p.price, p.stock, p.is_active,
                 (SELECT TOP 1 pi.image_url FROM dbo.product_images pi
                  WHERE pi.product_id = p.id
                  ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.id ASC) AS imageUrl
          FROM dbo.products p WITH (UPDLOCK, ROWLOCK)
          WHERE p.id = @productId
        `);

      const product = prodRes.recordset[0];
      if (!product || !product.is_active) {
        await tx.rollback();
        activeTx = false;
        return res.status(404).json({ message: `Sản phẩm #${productId} không tồn tại.` });
      }
      if (product.stock < qty) {
        await tx.rollback();
        activeTx = false;
        return res.status(400).json({
          message: `"${product.name}" chỉ còn ${product.stock} sản phẩm trong kho.`,
        });
      }

      const lineTotal = Number(product.price) * qty;
      subtotal += lineTotal;
      verifiedItems.push({ product, qty, lineTotal });
    }

    const shipping = await getStoreSettings(tx);
    const shippingFee = subtotal >= shipping.freeThreshold ? 0 : shipping.defaultFee;

    let promoId = null;
    let promoSnapshot = null;
    let discountAmount = 0;

    if (rawPromo) {
      const promoRes = await new sql.Request(tx)
        .input('code', sql.VarChar(40), rawPromo)
        .query('SELECT * FROM dbo.promo_codes WITH (UPDLOCK, ROWLOCK) WHERE code = @code');

      const promo = promoRes.recordset[0];
      const valid =
        promo &&
        promo.is_active &&
        (!promo.expires_at || new Date(promo.expires_at) >= new Date()) &&
        (promo.usage_limit === null || promo.used_count < promo.usage_limit) &&
        subtotal >= promo.min_order_amount;

      if (!valid) {
        await tx.rollback();
        activeTx = false;
        return res.status(400).json({ message: 'Mã giảm giá không hợp lệ hoặc đã hết hạn.' });
      }

      promoId = promo.id;
      promoSnapshot = promo.code;
      discountAmount = Math.round(subtotal * (promo.discount_percent / 100));

      await new sql.Request(tx)
        .input('id', sql.Int, promo.id)
        .query('UPDATE dbo.promo_codes SET used_count = used_count + 1 WHERE id = @id');
    }

    const totalAmount = Math.max(0, subtotal + shippingFee - discountAmount);
    const orderCode = generateOrderCode();

    const orderRes = await new sql.Request(tx)
      .input('orderCode', sql.VarChar(32), orderCode)
      .input('userId', sql.Int, req.user ? req.user.id : null)
      .input('customerName', sql.NVarChar(120), customerName)
      .input('customerPhone', sql.VarChar(20), customerPhone)
      .input('customerEmail', sql.VarChar(191), customerEmail)
      .input('shippingAddress', sql.NVarChar(255), shippingAddress)
      .input('note', sql.NVarChar(sql.MAX), note)
      .input('paymentMethod', sql.VarChar(20), paymentMethod)
      .input('promoId', sql.Int, promoId)
      .input('promoSnapshot', sql.VarChar(40), promoSnapshot)
      .input('subtotal', sql.Int, subtotal)
      .input('discountAmount', sql.Int, discountAmount)
      .input('shippingFee', sql.Int, shippingFee)
      .input('totalAmount', sql.Int, totalAmount)
      .query(`
        INSERT INTO dbo.orders
          (order_code, user_id, customer_name, customer_phone, customer_email, shipping_address,
           note, payment_method, promo_code_id, promo_code_snapshot, subtotal, discount_amount,
           shipping_fee, total_amount)
        OUTPUT INSERTED.id
        VALUES
          (@orderCode, @userId, @customerName, @customerPhone, @customerEmail, @shippingAddress,
           @note, @paymentMethod, @promoId, @promoSnapshot, @subtotal, @discountAmount,
           @shippingFee, @totalAmount)
      `);

    const orderId = orderRes.recordset[0].id;

    for (const v of verifiedItems) {
      await new sql.Request(tx)
        .input('orderId', sql.Int, orderId)
        .input('productId', sql.Int, v.product.id)
        .input('productName', sql.NVarChar(200), v.product.name)
        .input('productImage', sql.NVarChar(500), v.product.imageUrl || null)
        .input('unitPrice', sql.Int, Number(v.product.price))
        .input('qty', sql.Int, v.qty)
        .input('lineTotal', sql.Int, v.lineTotal)
        .query(`
          INSERT INTO dbo.order_items
            (order_id, product_id, product_name_snapshot, product_image_snapshot, unit_price, quantity, line_total)
          VALUES (@orderId, @productId, @productName, @productImage, @unitPrice, @qty, @lineTotal)
        `);

      await new sql.Request(tx)
        .input('qty', sql.Int, v.qty)
        .input('productId', sql.Int, v.product.id)
        .query('UPDATE dbo.products SET stock = stock - @qty, updated_at = SYSDATETIME() WHERE id = @productId');
    }

    if (req.user) {
      await new sql.Request(tx)
        .input('userId', sql.Int, req.user.id)
        .query('DELETE FROM dbo.cart_items WHERE user_id = @userId');
    }

    await tx.commit();
    activeTx = false;

    res.status(201).json({
      message: 'Khởi tạo đơn hàng thành công!',
      order: {
        id: orderId,
        orderCode,
        subtotal,
        discountAmount,
        shippingFee,
        totalAmount,
        promoCode: promoSnapshot,
        status: 'pending',
      },
    });
  } catch (err) {
    if (activeTx) await tx.rollback().catch(() => {});
    next(err);
  }
});

// GET /api/orders/my (phải đặt trước /:orderCode)
router.get('/my', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPool();
    const orderRes = await pool
      .request()
      .input('userId', sql.Int, req.user.id)
      .query('SELECT * FROM dbo.orders WHERE user_id = @userId ORDER BY created_at DESC');

    const orders = orderRes.recordset;
    if (!orders.length) return res.json({ orders: [] });

    const itemReq = pool.request();
    const orderIn = bindList(itemReq, 'oid', orders.map((o) => o.id), sql.Int);
    const itemsRes = await itemReq.query(
      `SELECT * FROM dbo.order_items WHERE order_id IN (${orderIn})`
    );

    const itemMap = new Map();
    for (const it of itemsRes.recordset) {
      if (!itemMap.has(it.order_id)) itemMap.set(it.order_id, []);
      itemMap.get(it.order_id).push(it);
    }

    res.json({
      orders: orders.map((o) => formatOrder(o, itemMap.get(o.id) || [])),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/:orderCode
router.get('/:orderCode', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPool();
    const orderRes = await pool
      .request()
      .input('orderCode', sql.VarChar(32), req.params.orderCode)
      .query('SELECT * FROM dbo.orders WHERE order_code = @orderCode');

    const order = orderRes.recordset[0];
    if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng.' });
    if (order.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Bạn không có quyền xem đơn hàng này.' });
    }

    const itemsRes = await pool
      .request()
      .input('orderId', sql.Int, order.id)
      .query('SELECT * FROM dbo.order_items WHERE order_id = @orderId');

    res.json({ order: formatOrder(order, itemsRes.recordset) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/orders/:id/status (Admin — hủy đơn sẽ tự hoàn tồn kho)
router.patch('/:id/status', requireAuth, requireAdmin, async (req, res, next) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  let activeTx = false;

  try {
    const id = parseInt(req.params.id, 10);
    const allowed = ['pending', 'confirmed', 'shipping', 'completed', 'cancelled'];
    const nextStatus = req.body.status;

    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: 'ID đơn hàng không hợp lệ.' });
    }
    if (!allowed.includes(nextStatus)) {
      return res.status(400).json({ message: 'Trạng thái đơn hàng không hợp lệ.' });
    }

    await tx.begin();
    activeTx = true;

    const orderRes = await new sql.Request(tx)
      .input('id', sql.Int, id)
      .query('SELECT id, status FROM dbo.orders WITH (UPDLOCK, ROWLOCK) WHERE id = @id');

    const order = orderRes.recordset[0];
    if (!order) {
      await tx.rollback();
      activeTx = false;
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng.' });
    }

    if (nextStatus === 'cancelled' && order.status !== 'cancelled') {
      const itemsRes = await new sql.Request(tx)
        .input('orderId', sql.Int, id)
        .query('SELECT product_id, quantity FROM dbo.order_items WHERE order_id = @orderId');

      for (const it of itemsRes.recordset) {
        await new sql.Request(tx)
          .input('qty', sql.Int, it.quantity)
          .input('productId', sql.Int, it.product_id)
          .query('UPDATE dbo.products SET stock = stock + @qty, updated_at = SYSDATETIME() WHERE id = @productId');
      }
    }

    await new sql.Request(tx)
      .input('status', sql.VarChar(20), nextStatus)
      .input('id', sql.Int, id)
      .query('UPDATE dbo.orders SET status = @status, updated_at = SYSDATETIME() WHERE id = @id');

    await tx.commit();
    activeTx = false;
    res.json({ id, status: nextStatus, message: 'Đã cập nhật trạng thái đơn hàng.' });
  } catch (err) {
    if (activeTx) await tx.rollback().catch(() => {});
    next(err);
  }
});

module.exports = router;