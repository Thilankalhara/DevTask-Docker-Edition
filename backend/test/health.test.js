import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

test('health endpoint identifies the API as healthy', async (context) => {
  const server = app.listen(0, '127.0.0.1');
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', service: 'autodeploy-api' });
});

test('health endpoint allows the configured dashboard origin only', async (context) => {
  const originalCorsOrigin = process.env.CORS_ORIGIN;
  process.env.CORS_ORIGIN = 'https://thilankalhara.github.io';

  const server = app.listen(0, '127.0.0.1');
  context.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });

    if (originalCorsOrigin === undefined) {
      delete process.env.CORS_ORIGIN;
    } else {
      process.env.CORS_ORIGIN = originalCorsOrigin;
    }
  });
  await new Promise((resolve) => server.once('listening', resolve));

  const url = `http://127.0.0.1:${server.address().port}/api/health`;
  const allowedResponse = await fetch(url, {
    headers: { Origin: 'https://thilankalhara.github.io' },
  });
  const rejectedResponse = await fetch(url, {
    headers: { Origin: 'https://example.com' },
  });

  assert.equal(allowedResponse.headers.get('access-control-allow-origin'), 'https://thilankalhara.github.io');
  assert.equal(rejectedResponse.headers.get('access-control-allow-origin'), null);
});
