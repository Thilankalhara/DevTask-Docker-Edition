import express from 'express';
import helmet from 'helmet';

const app = express();

app.disable('x-powered-by');
app.use(helmet());

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', service: 'autodeploy-api' });
});

export default app;
