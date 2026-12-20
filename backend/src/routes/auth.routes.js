const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sql, getPool } = require('../config/db');
const { requireAuth, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signToken(user, rememberMe = false) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.full_name, role: user.role },
    JWT_SECRET,
    { expiresIn: rememberMe ? '30d' : '1d' }
  );
}

function formatUser(u) {
  return {
    id: u.id,
    name: u.full_name,
    email: u.email,
    phone: u.phone || '',
    address: u.address || '',
    avatarUrl: u.avatar_url || null,
    role: u.role,
  };
}

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const firstName = String(req.body.firstName || '').trim();
    const lastName = String(req.body.lastName || '').trim();
    const fullName = String(req.body.name || `${firstName} ${lastName}`).trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim() || null;
    const password = String(req.body.password || '');

    if (!fullName) {
      return res.status(400).json({ message: 'Vui lòng nhập họ tên.' });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: 'Định dạng email không hợp lệ.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Mật khẩu phải chứa ít nhất 6 ký tự.' });
    }

    const pool = await getPool();
    const exists = await pool
      .request()
      .input('email', sql.VarChar(191), email)
      .query('SELECT id FROM dbo.users WHERE email = @email');

    if (exists.recordset.length > 0) {
      return res.status(409).json({ message: 'Mã định danh email này đã được kích hoạt trên hệ thống.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const inserted = await pool
      .request()
      .input('fullName', sql.NVarChar(120), fullName)
      .input('email', sql.VarChar(191), email)
      .input('passwordHash', sql.VarChar(255), passwordHash)
      .input('phone', sql.VarChar(20), phone)
      .query(`
        INSERT INTO dbo.users (full_name, email, password_hash, phone, role)
        OUTPUT INSERTED.*
        VALUES (@fullName, @email, @passwordHash, @phone, 'customer')
      `);

    const user = inserted.recordset[0];
    const token = signToken(user, false);
    res.status(201).json({ token, user: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const rememberMe = Boolean(req.body.rememberMe);

    if (!EMAIL_RE.test(email) || !password) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ email và mật khẩu.' });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('email', sql.VarChar(191), email)
      .query('SELECT * FROM dbo.users WHERE email = @email');

    const user = result.recordset[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ message: 'Tài khoản hoặc mật khẩu không chính xác.' });
    }

    const token = signToken(user, rememberMe);
    res.json({ token, user: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, req.user.id)
      .query('SELECT * FROM dbo.users WHERE id = @id');

    if (!result.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    }
    res.json({ user: formatUser(result.recordset[0]) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (_req, res) => {
  res.json({ message: 'Đã đăng xuất.' });
});

module.exports = router;