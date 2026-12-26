const axios = require('axios');

const BASE_URL = process.env.PAYMENT_SERVICE_URL || 'http://localhost:3003';

async function createPayment(orderId, amount) {
  const response = await axios.post(`${BASE_URL}/api/payments`, { order_id: orderId, amount }, { timeout: 3000 });
  return response.data;
}

module.exports = { createPayment };
