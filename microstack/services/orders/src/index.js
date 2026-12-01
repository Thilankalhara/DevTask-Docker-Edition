import express from 'express';
import helmet from 'helmet';
import { authenticate } from '@microstack/shared/auth';
import { createPool, initializeDatabase, isDatabaseReady } from '@microstack/shared/db';
import { requestLogging, startTelemetry } from '@microstack/shared/telemetry';

const port = Number(process.env.PORT || 8080);
const pool = createPool();
const catalogUrl = process.env.CATALOG_SERVICE_URL || 'http://catalog:8080';
const internalApiKey = process.env.INTERNAL_API_KEY;
const schema = `
  CREATE TABLE IF NOT EXISTS microstack.orders (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL,
    product_id BIGINT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
    reservation_id UUID NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`;

async function releaseReservation(reservationId) {
  const response = await fetch(`${catalogUrl}/internal/reservations/${reservationId}/release`, {
    method: 'POST',
    headers: { 'x-internal-api-key': internalApiKey },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Catalog reservation release failed with status ${response.status}.`);
  }
}

async function start() {
  await initializeDatabase(pool, [schema]);
  const telemetry = await startTelemetry('orders-service');
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));
  app.use(requestLogging(telemetry));
  app.get('/health', async (_request, response, next) => {
    try {
      await isDatabaseReady(pool);
      response.json({ status: 'ok', service: 'orders' });
    } catch (error) {
      next(error);
    }
  });

  app.get('/orders', authenticate, async (request, response, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, product_id, product_name, quantity, unit_price_cents, created_at
         FROM microstack.orders WHERE user_id = $1 ORDER BY created_at DESC, id DESC`,
        [request.user.id],
      );
      response.json(rows);
    } catch (error) {
      next(error);
    }
  });

  app.post('/orders', authenticate, async (request, response, next) => {
    const productId = Number(request.body?.productId);
    const quantity = Number(request.body?.quantity);
    if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 50) {
      response.status(400).json({ error: 'Provide a valid product id and quantity between 1 and 50.' });
      return;
    }

    let reservationId;
    try {
      const reservation = await fetch(`${catalogUrl}/internal/reservations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-api-key': internalApiKey },
        body: JSON.stringify({ productId, quantity }),
        signal: AbortSignal.timeout(5000),
      });
      const reservationBody = await reservation.json();
      if (!reservation.ok) {
        response.status(reservation.status).json(reservationBody);
        return;
      }
      reservationId = reservationBody.reservationId;
      const { rows } = await pool.query(
        `INSERT INTO microstack.orders
          (user_id, product_id, product_name, quantity, unit_price_cents, reservation_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, product_id, product_name, quantity, unit_price_cents, created_at`,
        [
          request.user.id,
          reservationBody.product.id,
          reservationBody.product.name,
          quantity,
          reservationBody.product.price_cents,
          reservationId,
        ],
      );
      response.status(201).json(rows[0]);
    } catch (error) {
      if (reservationId) {
        try {
          await releaseReservation(reservationId);
        } catch (releaseError) {
          telemetry.error('Order compensation failed', {
            reservation_id: reservationId,
            error: releaseError.message,
          });
        }
      }
      next(error);
    }
  });

  app.use((error, _request, response, _next) => {
    telemetry.error('Orders request failed', { error: error.message });
    response.status(500).json({ error: 'An unexpected orders service error occurred.' });
  });

  const server = app.listen(port, '0.0.0.0', () => telemetry.info('Orders service listening', { port }));
  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await telemetry.shutdown();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch(async (error) => {
  console.error('Orders service failed to start.', error);
  await pool.end();
  process.exitCode = 1;
});
