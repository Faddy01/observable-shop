const axios = require('axios');
const { withRetry, notDelivered, temporary } = require('./retry');

const BASE_URL = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3001';

async function getProduct(id) {
  try {
    const url = `${BASE_URL}/api/products/${encodeURIComponent(id)}`;
    // Reading changes nothing, so it is safe to repeat
    const response = await withRetry('Get product', () => axios.get(url, { timeout: 3000 }), temporary);
    return response.data.data;
  } catch (err) {
    const status = err.response && err.response.status;
    if (status === 400 || status === 404) return null;
    throw err;
  }
}

// Returns false if the Product Service says there is not enough stock
async function reduceStock(id, quantity) {
  try {
    // Repeating this could take stock twice, so retry only if the request never arrived
    const url = `${BASE_URL}/api/products/${encodeURIComponent(id)}/reduce-stock`;
    await withRetry('Reduce stock', () => axios.post(url, { quantity }, { timeout: 3000 }), notDelivered);
    return true;
  } catch (err) {
    if (err.response && err.response.status === 409) return false;
    throw err;
  }
}

async function restoreStock(id, quantity) {
  const url = `${BASE_URL}/api/products/${encodeURIComponent(id)}/restore-stock`;
  await withRetry('Restore stock', () => axios.post(url, { quantity }, { timeout: 3000 }), notDelivered);
}

module.exports = { getProduct, reduceStock, restoreStock };
