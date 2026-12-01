import express from 'express';
import helmet from 'helmet';

const app = express();

app.disable('x-powered-by');
app.use(helmet());

app.use((request, response, next) => {
  const origin = request.get('Origin');
  const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (origin && allowedOrigins.includes(origin)) {
    response.set('Access-Control-Allow-Origin', origin);
    response.vary('Origin');

    if (request.method === 'OPTIONS') {
      response.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      return response.sendStatus(204);
    }
  } else if (origin && request.method === 'OPTIONS') {
    return response.sendStatus(403);
  }

  next();
});

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', service: 'autodeploy-api' });
});

export default app;
