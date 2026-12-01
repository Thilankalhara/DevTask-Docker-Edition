import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { validInternalKey } from '@microstack/shared/auth';
import { createClient } from 'redis';
import { createPool, initializeDatabase, isDatabaseReady } from '@microstack/shared/db';
import { requestLogging, startTelemetry } from '@microstack/shared/telemetry';

const port = Number(process.env.PORT || 8080);
const pool = createPool();
const redis = createClient({
  socket: { host: process.env.REDIS_HOST || 'redis', port: Number(process.env.REDIS_PORT || 6379) },
  password: process.env.REDIS_PASSWORD,
});
const productsCacheKey = 'catalog:products';
const schema = `
  CREATE TABLE IF NOT EXISTS microstack.products (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    stock INTEGER NOT NULL CHECK (stock >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`;
const reservationsSchema = `
  CREATE TABLE IF NOT EXISTS microstack.reservations (
    id UUID PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES microstack.products(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    status TEXT NOT NULL CHECK (status IN ('reserved', 'released')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`;

async function start() {
  await initializeDatabase(pool, [schema, reservationsSchema]);
  await pool.query(`
    INSERT INTO microstack.products (name, description, price_cents, stock)
    SELECT seed.name, seed.description, seed.price_cents, seed.stock
    FROM (VALUES
      ('Docker Field Guide', 'A practical guide to containers and image layers.', 2499, 25),
      ('Observability Starter Kit', 'A hands-on introduction to traces, metrics, and logs.', 3999, 18),
      ('Microservices Blueprint', 'Patterns for resilient services and API gateways.', 3299, 12)
    ) AS seed(name, description, price_cents, stock)
    WHERE NOT EXISTS (SELECT 1 FROM microstack.products)
  `);
  await redis.connect();
  const telemetry = await startTelemetry('catalog-service');
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));
  app.use(requestLogging(telemetry));
  app.get('/health', async (_request, response, next) => {
    try {
      await isDatabaseReady(pool);
      await redis.ping();
      response.json({ status: 'ok', service: 'catalog' });
    } catch (error) {
      next(error);
    }
  });

  app.get('/products', async (_request, response, next) => {
    try {
      const cached = await redis.get(productsCacheKey);
      if (cached) {
        response.set('x-cache', 'HIT').json(JSON.parse(cached));
        return;
      }
      const { rows } = await pool.query(
        'SELECT id, name, description, price_cents, stock FROM microstack.products ORDER BY id',
      );
      await redis.set(productsCacheKey, JSON.stringify(rows), { EX: 30 });
      response.set('x-cache', 'MISS').json(rows);
    } catch (error) {
      next(error);
    }
  });

  app.post('/internal/reservations', async (request, response, next) => {
    if (!validInternalKey(request)) {
      response.status(403).json({ error: 'Internal service authentication failed.' });
      return;
    }
    const productId = Number(request.body?.productId);
    const quantity = Number(request.body?.quantity);
    if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 50) {
      response.status(400).json({ error: 'Provide a valid product id and quantity between 1 and 50.' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'UPDATE microstack.products SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING id, name, price_cents',
        [quantity, productId],
      );
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        response.status(409).json({ error: 'Product not found or there is not enough stock.' });
        return;
      }
      const reservationId = randomUUID();
      await client.query(
        "INSERT INTO microstack.reservations (id, product_id, quantity, status) VALUES ($1, $2, $3, 'reserved')",
        [reservationId, productId, quantity],
      );
      await client.query('COMMIT');
      await redis.del(productsCacheKey);
      response.status(201).json({ reservationId, product: rows[0], quantity });
    } catch (error) {
      await client.query('ROLLBACK');
      next(error);
    } finally {
      client.release();
    }
  });

  app.post('/internal/reservations/:id/release', async (request, response, next) => {
    if (!validInternalKey(request)) {
      response.status(403).json({ error: 'Internal service authentication failed.' });
      return;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        "UPDATE microstack.reservations SET status = 'released' WHERE id = $1 AND status = 'reserved' RETURNING product_id, quantity",
        [request.params.id],
      );
      if (rows.length) {
        await client.query(
          'UPDATE microstack.products SET stock = stock + $1 WHERE id = $2',
          [rows[0].quantity, rows[0].product_id],
        );
      }
      await client.query('COMMIT');
      await redis.del(productsCacheKey);
      response.sendStatus(rows.length ? 204 : 404);
    } catch (error) {
      await client.query('ROLLBACK');
      next(error);
    } finally {
      client.release();
    }
  });

  app.use((error, _request, response, _next) => {
    telemetry.error('Catalog request failed', { error: error.message });
    response.status(500).json({ error: 'An unexpected catalog service error occurred.' });
  });

  const server = app.listen(port, '0.0.0.0', () => telemetry.info('Catalog service listening', { port }));
  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await redis.quit();
    await pool.end();
    await telemetry.shutdown();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch(async (error) => {
  console.error('Catalog service failed to start.', error);
  if (redis.isOpen) await redis.quit();
  await pool.end();
  process.exitCode = 1;
});
