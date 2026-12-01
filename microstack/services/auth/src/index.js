import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import helmet from 'helmet';
import { createToken } from '@microstack/shared/auth';
import { createPool, initializeDatabase, isDatabaseReady } from '@microstack/shared/db';
import { requestLogging, startTelemetry } from '@microstack/shared/telemetry';

const scrypt = promisify(scryptCallback);
const port = Number(process.env.PORT || 8080);
const pool = createPool();
const schema = `
  CREATE TABLE IF NOT EXISTS microstack.users (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`;

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = await scrypt(password, salt, 64);
  return { salt, hash: hash.toString('hex') };
}

async function start() {
  await initializeDatabase(pool, [schema]);
  const telemetry = await startTelemetry('auth-service');
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));
  app.use(requestLogging(telemetry));
  app.get('/health', async (_request, response, next) => {
    try {
      await isDatabaseReady(pool);
      response.json({ status: 'ok', service: 'auth' });
    } catch (error) {
      next(error);
    }
  });

  app.post('/register', async (request, response, next) => {
    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
    const password = request.body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 8 || password.length > 200) {
      response.status(400).json({ error: 'Provide a valid email and a password between 8 and 200 characters.' });
      return;
    }

    try {
      const { salt, hash } = await hashPassword(password);
      const { rows } = await pool.query(
        'INSERT INTO microstack.users (id, email, password_salt, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, email',
        [randomUUID(), email, salt, hash],
      );
      const user = rows[0];
      response.status(201).json({ user, token: createToken(user) });
    } catch (error) {
      if (error.code === '23505') {
        response.status(409).json({ error: 'An account with that email already exists.' });
        return;
      }
      next(error);
    }
  });

  app.post('/login', async (request, response, next) => {
    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
    const password = request.body?.password;
    if (!email || typeof password !== 'string') {
      response.status(400).json({ error: 'Provide an email and password.' });
      return;
    }

    try {
      const { rows } = await pool.query(
        'SELECT id, email, password_salt, password_hash FROM microstack.users WHERE email = $1',
        [email],
      );
      const user = rows[0];
      if (!user) {
        response.status(401).json({ error: 'Email or password is incorrect.' });
        return;
      }
      const attempted = await scrypt(password, user.password_salt, 64);
      if (!timingSafeEqual(attempted, Buffer.from(user.password_hash, 'hex'))) {
        response.status(401).json({ error: 'Email or password is incorrect.' });
        return;
      }
      const publicUser = { id: user.id, email: user.email };
      response.json({ user: publicUser, token: createToken(publicUser) });
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _request, response, _next) => {
    telemetry.error('Auth request failed', { error: error.message });
    response.status(500).json({ error: 'An unexpected auth service error occurred.' });
  });

  const server = app.listen(port, '0.0.0.0', () => telemetry.info('Auth service listening', { port }));
  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await telemetry.shutdown();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch(async (error) => {
  console.error('Auth service failed to start.', error);
  await pool.end();
  process.exitCode = 1;
});
