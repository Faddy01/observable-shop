const express = require('express');
const pool = require('./config/database');
const Payment = require('./models/payment');

const app = express();
const PORT = process.env.PORT || 3003;

app.use(express.json());

// Payments are simulated: no real money and no payment provider.
// They are saved in payment_db.
const LIMIT = 10000;
const MAX_AMOUNT = 99999999.99;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.post('/api/payments', async (req, res) => {
  const { order_id, amount } = req.body || {};
  if (typeof order_id !== 'string' || !order_id || order_id.length > 64
    || typeof amount !== 'number' || !(amount >= 0.01 && amount <= MAX_AMOUNT)) {
    return res.status(400).json({ error: 'order_id and a positive amount are required' });
  }
  try {
    const rounded = Math.round(amount * 100) / 100;
    const payment = await Payment.create(order_id, rounded, rounded <= LIMIT ? 'SUCCESS' : 'FAILED');
    if (payment) return res.status(201).json(payment);

    // One payment per order: a repeated request gets the first payment back
    const existing = await Payment.findByOrderId(order_id);
    if (existing.amount !== rounded) {
      return res.status(409).json({ error: 'This order already has a payment with another amount' });
    }
    res.status(200).json(existing);
  } catch (err) {
    console.error(`Create payment failed: ${err.message}`);
    res.status(500).json({ error: 'Could not save the payment' });
  }
});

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

// Ready only if the database answers
app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'not ready' });
  }
});

app.listen(PORT, () => {
  console.log(`Payment Service running on port ${PORT}`);
});
