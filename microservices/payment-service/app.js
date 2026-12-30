const express = require('express');
const client = require('prom-client');
const { trace } = require('@opentelemetry/api');
const pool = require('./config/database');
const Payment = require('./models/payment');
const { connect, publish, QUEUES } = require('./config/queue');

const app = express();
const PORT = process.env.PORT || 3003;

// Prometheus metrics
client.collectDefaultMetrics();
const httpRequests = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
});
const paymentsCreated = new client.Counter({
  name: 'payments_created_total',
  help: 'Total number of new payments',
  labelNames: ['status'],
});

app.use(express.json());

app.use((req, res, next) => {
  // Links the log line to its trace in Jaeger
  const traceId = trace.getActiveSpan()?.spanContext().traceId;
  res.on('finish', () => {
    if (req.path === '/metrics') return;
    const route = req.route ? req.route.path : 'unknown';
    httpRequests.inc({ method: req.method, route, status_code: res.statusCode });
    // One JSON line per request, collected by Filebeat
    if (!['/health', '/ready'].includes(req.path)) {
      console.log(JSON.stringify({
        service: 'payment-service', message: 'HTTP Request', method: req.method,
        path: req.originalUrl, status: res.statusCode, trace_id: traceId,
      }));
    }
  });
  next();
});

// Payments are simulated: no real money and no payment provider.
// They are saved in payment_db.
const LIMIT = 10000;
const MAX_AMOUNT = 99999999.99;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const validRequest = (orderId, amount) => typeof orderId === 'string' && orderId.length > 0 && orderId.length <= 64
  && typeof amount === 'number' && amount >= 0.01 && amount <= MAX_AMOUNT;

// Used by the REST call and by the queue. One payment per order.
async function pay(orderId, amount) {
  const rounded = Math.round(amount * 100) / 100;
  const payment = await Payment.create(orderId, rounded, rounded <= LIMIT ? 'SUCCESS' : 'FAILED');
  if (payment) {
    paymentsCreated.inc({ status: payment.status });
    return { code: 201, payment };
  }
  // A repeated request gets the first payment back
  const existing = await Payment.findByOrderId(orderId);
  return { code: existing.amount === rounded ? 200 : 409, payment: existing };
}

app.post('/api/payments', async (req, res) => {
  const { order_id, amount } = req.body || {};
  if (!validRequest(order_id, amount)) {
    return res.status(400).json({ error: 'order_id and a positive amount are required' });
  }
  try {
    const { code, payment } = await pay(order_id, amount);
    if (code === 409) return res.status(409).json({ error: 'This order already has a payment with another amount' });
    res.status(code).json(payment);
  } catch (err) {
    console.error(`Create payment failed: ${err.message}`);
    res.status(500).json({ error: 'Could not save the payment' });
  }
});

// A payment request that waited in the queue. Throwing puts it back.
async function handlePaymentRequest({ order_id, amount }) {
  if (!validRequest(order_id, amount)) return console.error('Invalid payment request dropped');
  const { code, payment } = await pay(order_id, amount);
  if (code === 409) return console.error(`Payment request for order ${order_id} dropped: another amount`);
  await publish(QUEUES.results, { order_id, status: payment.status });
  console.log(`Queued payment for order ${order_id}: ${payment.status}`);
}

app.get('/api/payments/:id', async (req, res) => {
  try {
    const payment = UUID.test(req.params.id) && await Payment.findById(req.params.id);
    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    res.json(payment);
  } catch (err) {
    console.error(`Read payment failed: ${err.message}`);
    res.status(500).json({ error: 'Could not read the payment' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'payment-service' });
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});

// Ready only if the database answers
app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'not ready' });
  }
});

// Start only when run directly, so that tests can load the app without it
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Payment Service running on port ${PORT}`);
    connect(QUEUES.requests, handlePaymentRequest);
  });
}

module.exports = app;
