const crypto = require('crypto');
const pool = require('../config/database');

const toPayment = (row) => row && { ...row, amount: Number(row.amount) };

class Payment {
  // Returns nothing if this order already has a payment (order_id is UNIQUE)
  static async create(orderId, amount, status) {
    const result = await pool.query(
      'INSERT INTO payments (id, order_id, amount, status) VALUES ($1, $2, $3, $4) ON CONFLICT (order_id) DO NOTHING RETURNING *',
      [crypto.randomUUID(), orderId, amount, status]
    );
    return toPayment(result.rows[0]);
  }

  static async findById(id) {
    const result = await pool.query('SELECT * FROM payments WHERE id = $1', [id]);
    return toPayment(result.rows[0]);
  }

  static async findByOrderId(orderId) {
    const result = await pool.query('SELECT * FROM payments WHERE order_id = $1', [orderId]);
    return toPayment(result.rows[0]);
  }
}

module.exports = Payment;
