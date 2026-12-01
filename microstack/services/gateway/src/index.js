import express from 'express';
import helmet from 'helmet';
import { startTelemetry, requestLogging } from '@microstack/shared/telemetry';

const port = Number(process.env.PORT || 8080);
const services = {
  auth: process.env.AUTH_SERVICE_URL || 'http://auth:8080',
  catalog: process.env.CATALOG_SERVICE_URL || 'http://catalog:8080',
  orders: process.env.ORDERS_SERVICE_URL || 'http://orders:8080',
};

async function start() {
  const telemetry = await startTelemetry('api-gateway');
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));
  app.use(requestLogging(telemetry));
  app.get('/health', (_request, response) => response.json({ status: 'ok' }));

  app.use('/api', async (request, response, next) => {
    const [, namespace, ...rest] = request.path.split('/');
    const service = services[namespace];
    if (!service) {
      response.status(404).json({ error: 'API route not found.' });
      return;
    }

    try {
      const target = new URL(`/${rest.join('/')}${request.url.includes('?') ? `?${request.url.split('?').slice(1).join('?')}` : ''}`, service);
      const headers = new Headers(request.headers);
      headers.delete('host');
      headers.delete('content-length');
      const upstream = await fetch(target, {
        method: request.method,
        headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : JSON.stringify(request.body ?? {}),
        signal: AbortSignal.timeout(10000),
      });
      response.status(upstream.status);
      const contentType = upstream.headers.get('content-type');
      if (contentType) response.set('content-type', contentType);
      const cacheStatus = upstream.headers.get('x-cache');
      if (cacheStatus) response.set('x-cache', cacheStatus);
      const body = await upstream.arrayBuffer();
      response.send(Buffer.from(body));
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _request, response, _next) => {
    telemetry.error('Gateway request failed', { error: error.message });
    response.status(502).json({ error: 'A downstream service is unavailable.' });
  });

  const server = app.listen(port, '0.0.0.0', () => telemetry.info('Gateway listening', { port }));
  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await telemetry.shutdown();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('Gateway failed to start.', error);
  process.exitCode = 1;
});
