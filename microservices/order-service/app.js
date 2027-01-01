const express = require('express');
const client = require('prom-client');
const { trace } = require('@opentelemetry/api');
const ordersRouter = require('./routes/orders');
const pool = require('./config/database');
const { connect, QUEUES } = require('./services/queue');

const app = express();
const PORT = process.env.PORT || 3002;

// Prometheus metrics
client.collectDefaultMetrics();
const httpRequests = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
});
const ordersCreated = new client.Counter({
  name: 'orders_created_total',
  help: 'Total number of orders created',
});

app.use(express.json());

app.use((req, res, next) => {
  // Links the log line to its trace in Jaeger
  const traceId = trace.getActiveSpan()?.spanContext().traceId;
  res.on('finish', () => {
    if (req.path === '/metrics') return;
    const route = req.route ? req.baseUrl + req.route.path : 'unknown';
    httpRequests.inc({ method: req.method, route, status_code: res.statusCode });
    if (req.method === 'POST' && route === '/api/orders/' && res.statusCode === 201) {
      ordersCreated.inc();
    }
    // One JSON line per request, collected by Filebeat
    if (!['/health', '/ready'].includes(req.path)) {
      console.log(JSON.stringify({
        service: 'order-service', message: 'HTTP Request', method: req.method,
        path: req.originalUrl, status: res.statusCode, trace_id: traceId,
      }));
    }
  });
  next();
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'order-service' });
});

// Ready only if the database answers. RabbitMQ is not checked: it is only the
// fallback, and orders still work without it.
app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'not ready' });
  }
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});

app.use('/api/orders', ordersRouter);

app.use((err, req, res, next) => {
  console.error(err.message);
  // Another service is down or broken: say so instead of a general 500
  if (err.isAxiosError && (!err.response || err.response.status >= 500)) {
    return res.status(503).json({ error: 'A required service is not available, try again later' });
  }
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Order Service running on port ${PORT}`);
  connect(QUEUES.results, ordersRouter.applyPaymentResult);
});
