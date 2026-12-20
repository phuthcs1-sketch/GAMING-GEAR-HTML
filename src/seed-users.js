require('dotenv').config();
const bcrypt = require('bcryptjs');
const { sql, getPool } = require('./config/db');

async function seedUsers() {
  const pool = await getPool();
  const accounts = [
    {
      fullName: 'Gamer Demo',
      email: 'demo@gearnexus.com',
      password: 'demo123',
      phone: '0905000001',
      role: 'customer',
    },
    {
      fullName: 'GearNexus Admin',
      email: 'admin@gearnexus.com',
      password: 'Admin@123',
      phone: '0905000000',
      role: 'admin',
    },
  ];

  for (const acc of accounts) {
    const hash = await bcrypt.hash(acc.password, 10);
    await pool
      .request()
      .input('fullName', sql.NVarChar(120), acc.fullName)
      .input('email', sql.VarChar(191), acc.email)
      .input('passwordHash', sql.VarChar(255), hash)
      .input('phone', sql.VarChar(20), acc.phone)
      .input('role', sql.VarChar(20), acc.role)
      .query(`
        IF EXISTS (SELECT 1 FROM dbo.users WHERE email = @email)
          UPDATE dbo.users
          SET full_name = @fullName,
              password_hash = @passwordHash,
              role = @role,
              updated_at = SYSDATETIME()
          WHERE email = @email;
        ELSE
          INSERT INTO dbo.users (full_name, email, password_hash, phone, role)
          VALUES (@fullName, @email, @passwordHash, @phone, @role);
      `);
    console.log(`Seeded: ${acc.email} (${acc.role})`);
  }

  await pool.close();
}

seedUsers().catch((err) => {
  console.error('Lỗi seed users:', err);
  process.exit(1);
});