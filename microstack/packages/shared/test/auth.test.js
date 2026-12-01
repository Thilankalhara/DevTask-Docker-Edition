import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { authenticate, createToken, validInternalKey } from '../src/auth.js';

test('validInternalKey requires a matching non-empty key', () => {
  process.env.INTERNAL_API_KEY = 'shared-test-key';
  assert.equal(validInternalKey({ get: () => 'shared-test-key' }), true);
  assert.equal(validInternalKey({ get: () => 'wrong-key' }), false);
  assert.equal(validInternalKey({ get: () => undefined }), false);
  delete process.env.INTERNAL_API_KEY;
});

test('authenticate accepts a valid token and exposes its subject', async () => {
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough';
  const app = express();
  app.get('/private', authenticate, (request, response) => response.json(request.user));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    const token = createToken({ id: 'user-123', email: 'learner@example.test' });
    const response = await fetch(`http://127.0.0.1:${address.port}/private`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 'user-123', email: 'learner@example.test' });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('authenticate rejects a missing token', async () => {
  const app = express();
  app.get('/private', authenticate, (_request, response) => response.sendStatus(204));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/private`);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Authentication required.' });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
