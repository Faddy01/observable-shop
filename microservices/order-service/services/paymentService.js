const axios = require('axios');
const { withRetry, temporary } = require('./retry');

const BASE_URL = process.env.PAYMENT_SERVICE_URL || 'http://localhost:3003';

async function createPayment(orderId, amount) {
  // Safe to repeat: the Payment Service keeps one payment per order
  const response = await withRetry(
    'Create payment',
    () => axios.post(`${BASE_URL}/api/payments`, { order_id: orderId, amount }, { timeout: 3000 }),
    temporary,
  );
  return response.data;
}

module.exports = { createPayment };
