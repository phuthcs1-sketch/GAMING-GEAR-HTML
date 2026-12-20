const sql = require('mssql');

const dbConfig = {
  user: process.env.DB_USER || 'sa',
  password: process.env.DB_PASSWORD || 'Admin123!',
  server: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'Gearnexus_db',
  options: {
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
};

if (process.env.DB_INSTANCE) {
  dbConfig.options.instanceName = process.env.DB_INSTANCE;
} else {
  dbConfig.port = Number(process.env.DB_PORT || 1433);
}

let pool = null;

async function getPool() {
  if (pool && pool.connected) return pool;
  pool = await new sql.ConnectionPool(dbConfig).connect();
  return pool;
}

// Helper bind mảng giá trị cho mệnh đề IN (...) an toàn trong mssql
function bindList(req, prefix, values, sqlType) {
  return values
    .map((val, i) => {
      const name = `${prefix}${i}`;
      req.input(name, sqlType, val);
      return `@${name}`;
    })
    .join(', ');
}

async function getStoreSettings(executor) {
  const target = executor || (await getPool());
  const result = await new sql.Request(target).query(
    'SELECT setting_key, setting_value FROM dbo.store_settings'
  );
  const map = Object.fromEntries(result.recordset.map((r) => [r.setting_key, r.setting_value]));
  return {
    freeThreshold: Number(map.shipping_free_threshold ?? 1000000),
    defaultFee: Number(map.shipping_default_fee ?? 40000),
    estimatedDays: map.shipping_estimated_days || '1–3',
  };
}

module.exports = { sql, getPool, bindList, getStoreSettings };