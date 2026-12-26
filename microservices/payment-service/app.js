const crypto = require('crypto');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3003;

app.use(express.json());

// Payments are simulated: no real money and no payment provider.
// They are kept in memory, so they are lost when the service restarts.
const payments = new Map();
const LIMIT = 10000;

app.post('/api/payments', (req, res) => {
  const { order_id, amount } = req.body || {};
  if (!order_id || typeof amount !== 'number' || amount <= 0) {
    return res.status(400).json({ error: 'order_id and a positive amount are required' });
  }
  const payment = {
    id: crypto.randomUUID(),
    order_id,
    amount,
    status: amount <= LIMIT ? 'SUCCESS' : 'FAILED',
  };
  payments.set(payment.id, payment);
  res.status(201).json(payment);
});

app.get('/api/payments/:id', (req, res) => {
  const payment = payments.get(req.params.id);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  res.json(payment);
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'payment-service' });
});

app.listen(PORT, () => {
  console.log(`Payment Service running on port ${PORT}`);
});
