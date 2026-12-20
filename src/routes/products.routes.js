const express = require('express');
const { sql, getPool, bindList, getStoreSettings } = require('../config/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

const CATEGORY_ALIAS = {
  keyboard: 'keyboard',
  'bàn phím': 'keyboard',
  mouse: 'mouse',
  chuột: 'mouse',
  audio: 'audio',
  'tai nghe': 'audio',
};

function normalizeCategoryTokens(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== 'all')
    .map((s) => CATEGORY_ALIAS[s] || s);
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function attachProductRelations(rows) {
  if (!rows.length) return [];
  const pool = await getPool();
  const ids = rows.map((r) => r.id);

  const imgReq = pool.request();
  const imgIn = bindList(imgReq, 'pid', ids, sql.Int);
  const imagesRes = await imgReq.query(`
    SELECT product_id, image_url FROM dbo.product_images
    WHERE product_id IN (${imgIn})
    ORDER BY is_primary DESC, sort_order ASC, id ASC
  `);

  const tagReq = pool.request();
  const tagIn = bindList(tagReq, 'tid', ids, sql.Int);
  const tagsRes = await tagReq.query(`
    SELECT pt.product_id, t.name FROM dbo.product_tags pt
    JOIN dbo.tags t ON t.id = pt.tag_id
    WHERE pt.product_id IN (${tagIn})
    ORDER BY t.name ASC
  `);

  const imageMap = new Map();
  for (const img of imagesRes.recordset) {
    if (!imageMap.has(img.product_id)) imageMap.set(img.product_id, []);
    imageMap.get(img.product_id).push(img.image_url);
  }

  const tagMap = new Map();
  for (const tg of tagsRes.recordset) {
    if (!tagMap.has(tg.product_id)) tagMap.set(tg.product_id, []);
    tagMap.get(tg.product_id).push(tg.name);
  }

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    category: r.category_name,
    categorySlug: r.category_slug,
    price: Number(r.price),
    originalPrice: Number(r.original_price),
    condition: r.product_condition,
    stock: Number(r.stock),
    rating: Number(r.rating_avg),
    reviews: Number(r.review_count),
    description: r.description,
    featured: Boolean(r.is_featured),
    images: imageMap.get(r.id) || [],
    tags: tagMap.get(r.id) || [],
    dateAdded: r.date_added,
  }));
}

// GET /api/products/meta/categories
router.get('/meta/categories', async (_req, res, next) => {
  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT c.id, c.name, c.slug, c.emoji, COUNT(p.id) AS productCount
      FROM dbo.categories c
      LEFT JOIN dbo.products p ON p.category_id = c.id AND p.is_active = 1
      GROUP BY c.id, c.name, c.slug, c.emoji, c.sort_order
      ORDER BY c.sort_order ASC
    `);
    res.json({ categories: result.recordset });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/meta/config
router.get('/meta/config', async (_req, res, next) => {
  try {
    const pool = await getPool();
    const shipping = await getStoreSettings(pool);
    const countRes = await pool
      .request()
      .query('SELECT COUNT(*) AS totalProducts FROM dbo.products WHERE is_active = 1');
    res.json({ shipping, totalProducts: countRes.recordset[0].totalProducts });
  } catch (err) {
    next(err);
  }
});

// GET /api/products?search=&category=&condition=&maxPrice=&featured=&sort=&page=&limit=
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool();
    const countReq = pool.request();
    const dataReq = pool.request();
    const where = ['p.is_active = 1'];

    const catTokens = normalizeCategoryTokens(req.query.category);
    if (catTokens.length) {
      const slugInC = bindList(countReq, 'cslug', catTokens, sql.NVarChar(80));
      const nameInC = bindList(countReq, 'cname', catTokens, sql.NVarChar(80));
      bindList(dataReq, 'cslug', catTokens, sql.NVarChar(80));
      bindList(dataReq, 'cname', catTokens, sql.NVarChar(80));
      where.push(`(LOWER(c.slug) IN (${slugInC}) OR LOWER(c.name) IN (${nameInC}))`);
    }

    if (req.query.condition) {
      const conds = String(req.query.condition)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (conds.length) {
        const condIn = bindList(countReq, 'cond', conds, sql.NVarChar(20));
        bindList(dataReq, 'cond', conds, sql.NVarChar(20));
        where.push(`p.product_condition IN (${condIn})`);
      }
    }

    if (req.query.maxPrice !== undefined && req.query.maxPrice !== '') {
      const maxPrice = Number(req.query.maxPrice);
      if (Number.isFinite(maxPrice) && maxPrice >= 0) {
        countReq.input('maxPrice', sql.Int, Math.floor(maxPrice));
        dataReq.input('maxPrice', sql.Int, Math.floor(maxPrice));
        where.push('p.price <= @maxPrice');
      }
    }

    if (req.query.featured === 'true' || req.query.featured === '1') {
      where.push('p.is_featured = 1');
    }

    const search = String(req.query.search || '').trim();
    if (search) {
      const like = `%${search}%`;
      countReq.input('search', sql.NVarChar(200), like);
      dataReq.input('search', sql.NVarChar(200), like);
      where.push(`(
        p.name LIKE @search OR
        c.name LIKE @search OR
        EXISTS (
          SELECT 1 FROM dbo.product_tags pt2
          JOIN dbo.tags t2 ON t2.id = pt2.tag_id
          WHERE pt2.product_id = p.id AND t2.name LIKE @search
        )
      )`);
    }

    const sortMap = {
      newest: 'p.date_added DESC, p.id DESC',
      'price-asc': 'p.price ASC, p.id ASC',
      'price-desc': 'p.price DESC, p.id DESC',
      rating: 'p.rating_avg DESC, p.review_count DESC',
      discount: '(p.original_price - p.price) DESC, p.id DESC',
    };
    const orderBy = sortMap[req.query.sort] || sortMap.newest;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 9));
    const offset = (page - 1) * limit;

    const whereSql = where.join(' AND ');

    const totalRes = await countReq.query(`
      SELECT COUNT(*) AS total
      FROM dbo.products p
      JOIN dbo.categories c ON c.id = p.category_id
      WHERE ${whereSql}
    `);
    const total = totalRes.recordset[0].total;

    dataReq.input('offset', sql.Int, offset);
    dataReq.input('limit', sql.Int, limit);
    const dataRes = await dataReq.query(`
      SELECT p.*, c.name AS category_name, c.slug AS category_slug
      FROM dbo.products p
      JOIN dbo.categories c ON c.id = p.category_id
      WHERE ${whereSql}
      ORDER BY ${orderBy}
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const items = await attachProductRelations(dataRes.recordset);
    const totalPages = Math.ceil(total / limit) || 1;

    res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page * limit < total,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:id
router.get('/:id', async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: 'ID sản phẩm không hợp lệ.' });
    }

    const pool = await getPool();
    const prodRes = await pool
      .request()
      .input('id', sql.Int, id)
      .query(`
        SELECT p.*, c.name AS category_name, c.slug AS category_slug
        FROM dbo.products p
        JOIN dbo.categories c ON c.id = p.category_id
        WHERE p.id = @id AND p.is_active = 1
      `);

    if (!prodRes.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy trang bị.' });
    }

    const [product] = await attachProductRelations(prodRes.recordset);

    const relatedRes = await pool
      .request()
      .input('catId', sql.Int, prodRes.recordset[0].category_id)
      .input('id', sql.Int, id)
      .query(`
        SELECT TOP 4 p.*, c.name AS category_name, c.slug AS category_slug
        FROM dbo.products p
        JOIN dbo.categories c ON c.id = p.category_id
        WHERE p.category_id = @catId AND p.id <> @id AND p.is_active = 1
        ORDER BY p.rating_avg DESC
      `);
    const related = await attachProductRelations(relatedRes.recordset);

    const reviewsRes = await pool
      .request()
      .input('id', sql.Int, id)
      .query(`
        SELECT r.id, r.rating, r.comment, r.created_at AS createdAt, u.full_name AS authorName
        FROM dbo.reviews r
        JOIN dbo.users u ON u.id = r.user_id
        WHERE r.product_id = @id
        ORDER BY r.created_at DESC
      `);

    res.json({ product, related, reviewsList: reviewsRes.recordset });
  } catch (err) {
    next(err);
  }
});

// POST /api/products (Admin)
router.post('/', requireAuth, requireAdmin, async (req, res, next) => {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  let activeTx = false;
  try {
    const {
      categoryId,
      name,
      price,
      originalPrice,
      condition = 'Like New',
      stock = 0,
      description = '',
      isFeatured = false,
      images = [],
      tags = [],
    } = req.body;

    if (!categoryId || !name || price == null || originalPrice == null) {
      return res.status(400).json({ message: 'Thiếu thông tin sản phẩm bắt buộc.' });
    }
    if (!['Like New', 'Good', 'Fair'].includes(condition)) {
      return res.status(400).json({ message: 'Tình trạng sản phẩm không hợp lệ.' });
    }

    await tx.begin();
    activeTx = true;

    const slug = `${slugify(name)}-${Date.now()}`;
    const insertRes = await new sql.Request(tx)
      .input('categoryId', sql.Int, Number(categoryId))
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('slug', sql.VarChar(220), slug)
      .input('price', sql.Int, Number(price))
      .input('originalPrice', sql.Int, Number(originalPrice))
      .input('condition', sql.NVarChar(20), condition)
      .input('stock', sql.Int, Number(stock))
      .input('description', sql.NVarChar(sql.MAX), String(description))
      .input('isFeatured', sql.Bit, Boolean(isFeatured))
      .query(`
        INSERT INTO dbo.products
          (category_id, name, slug, price, original_price, product_condition, stock, description, is_featured)
        OUTPUT INSERTED.id
        VALUES (@categoryId, @name, @slug, @price, @originalPrice, @condition, @stock, @description, @isFeatured)
      `);

    const productId = insertRes.recordset[0].id;

    for (let i = 0; i < images.length; i++) {
      await new sql.Request(tx)
        .input('productId', sql.Int, productId)
        .input('url', sql.NVarChar(500), String(images[i]))
        .input('isPrimary', sql.Bit, i === 0)
        .input('sortOrder', sql.Int, i)
        .query(`
          INSERT INTO dbo.product_images (product_id, image_url, is_primary, sort_order)
          VALUES (@productId, @url, @isPrimary, @sortOrder)
        `);
    }

    for (const rawTag of tags) {
      const t = String(rawTag).trim().toLowerCase();
      if (!t) continue;
      await new sql.Request(tx)
        .input('productId', sql.Int, productId)
        .input('tag', sql.NVarChar(60), t)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.tags WHERE name = @tag)
            INSERT INTO dbo.tags (name) VALUES (@tag);
          IF NOT EXISTS (
            SELECT 1 FROM dbo.product_tags
            WHERE product_id = @productId AND tag_id = (SELECT id FROM dbo.tags WHERE name = @tag)
          )
            INSERT INTO dbo.product_tags (product_id, tag_id)
            SELECT @productId, id FROM dbo.tags WHERE name = @tag;
        `);
    }

    await tx.commit();
    activeTx = false;
    res.status(201).json({ id: productId, slug, message: 'Đã thêm sản phẩm.' });
  } catch (err) {
    if (activeTx) await tx.rollback().catch(() => {});
    next(err);
  }
});

// PUT /api/products/:id (Admin)
router.put('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: 'ID sản phẩm không hợp lệ.' });
    }

    const pool = await getPool();
    const request = pool.request().input('id', sql.Int, id);
    const sets = [];

    const spec = {
      categoryId: ['category_id', sql.Int],
      name: ['name', sql.NVarChar(200)],
      price: ['price', sql.Int],
      originalPrice: ['original_price', sql.Int],
      condition: ['product_condition', sql.NVarChar(20)],
      stock: ['stock', sql.Int],
      description: ['description', sql.NVarChar(sql.MAX)],
      isFeatured: ['is_featured', sql.Bit],
      isActive: ['is_active', sql.Bit],
    };

    for (const [k, [col, type]] of Object.entries(spec)) {
      if (req.body[k] !== undefined) {
        if (k === 'condition' && !['Like New', 'Good', 'Fair'].includes(req.body[k])) {
          return res.status(400).json({ message: 'Tình trạng sản phẩm không hợp lệ.' });
        }
        request.input(k, type, req.body[k]);
        sets.push(`${col} = @${k}`);
      }
    }

    if (!sets.length) {
      return res.status(400).json({ message: 'Không có trường nào cần cập nhật.' });
    }

    sets.push('updated_at = SYSDATETIME()');
    const result = await request.query(
      `UPDATE dbo.products SET ${sets.join(', ')} WHERE id = @id`
    );

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm.' });
    }
    res.json({ message: 'Đã cập nhật sản phẩm.' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/products/:id (Admin - ẩn mềm để giữ lịch sử đơn hàng)
router.delete('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: 'ID sản phẩm không hợp lệ.' });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, id)
      .query('UPDATE dbo.products SET is_active = 0, updated_at = SYSDATETIME() WHERE id = @id');

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm.' });
    }
    res.json({ message: 'Đã ngừng kinh doanh sản phẩm.' });
  } catch (err) {
    next(err);
  }
});

module.exports = { router, attachProductRelations };