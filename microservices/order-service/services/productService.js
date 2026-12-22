const axios = require('axios');

const BASE_URL = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3001';

async function getProduct(id) {
  try {
    const url = `${BASE_URL}/api/products/${encodeURIComponent(id)}`;
    const response = await axios.get(url, { timeout: 3000 });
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
    await axios.post(`${BASE_URL}/api/products/${encodeURIComponent(id)}/reduce-stock`, { quantity }, { timeout: 3000 });
    return true;
  } catch (err) {
    if (err.response && err.response.status === 409) return false;
    throw err;
  }
}

async function restoreStock(id, quantity) {
  await axios.post(`${BASE_URL}/api/products/${encodeURIComponent(id)}/restore-stock`, { quantity }, { timeout: 3000 });
}

module.exports = { getProduct, reduceStock, restoreStock };
