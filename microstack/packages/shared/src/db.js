import pg from 'pg';

const { Pool } = pg;

export function createPool() {
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'microstack',
    user: process.env.DB_USER || 'microstack',
    password: process.env.DB_PASSWORD,
    max: 10,
    connectionTimeoutMillis: 5000,
  });
}

export async function initializeDatabase(pool, statements) {
  await pool.query('CREATE SCHEMA IF NOT EXISTS microstack');
  for (const statement of statements) {
    await pool.query(statement);
  }
}

export async function isDatabaseReady(pool) {
  await pool.query('SELECT 1');
  return true;
}
