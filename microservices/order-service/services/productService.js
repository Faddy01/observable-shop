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

module.exports = { getProduct };
