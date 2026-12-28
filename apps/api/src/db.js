import pg from 'pg';

const { Pool } = pg;

let pool = null;

export function isDbEnabled() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

function shouldUseSsl(connectionString) {
  if (process.env.DATABASE_SSL === 'false') return false;
  if (process.env.DATABASE_SSL === 'true') return true;
  const lower = String(connectionString || '').toLowerCase();
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

export function getPool() {
  if (!isDbEnabled()) return null;
  if (!pool) {
    const connectionString = process.env.DATABASE_URL.trim();
    pool = new Pool({
      connectionString,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
  }
  return pool;
}

export async function query(text, params = []) {
  const activePool = getPool();
  if (!activePool) {
    throw new Error('DATABASE_URL no configurada');
  }
  return activePool.query(text, params);
}

export async function verifyDbConnection() {
  if (!isDbEnabled()) {
    return { connected: false, mode: 'memory-fallback' };
  }
  const activePool = getPool();
  const res = await activePool.query('SELECT NOW() AS now');
  return {
    connected: true,
    mode: 'postgresql',
    serverTime: res.rows[0]?.now || null,
  };
}
