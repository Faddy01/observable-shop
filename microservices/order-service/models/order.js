const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');

class Order {
  static async create(productId, quantity, totalPrice) {
    const result = await pool.query(
      'INSERT INTO orders (id, product_id, quantity, total_price) VALUES ($1, $2, $3, $4) RETURNING *',
      [uuidv4(), productId, quantity, totalPrice]
    );
    return result.rows[0];
  }

  static async findAll(limit = 10, offset = 0) {
    const result = await pool.query(
      'SELECT * FROM orders ORDER BY created_at DESC LIMIT $1 OFFSET $2',
      [limit, offset]
    );
    return result.rows;
  }

  static async findById(id) {
    const result = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    return result.rows[0];
  }

  // Changes the status only if it is still the expected one
  static async updateStatus(id, status, expected) {
    const result = await pool.query(
      'UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 AND status = $3 RETURNING *',
      [status, id, expected]
    );
    return result.rows[0];
  }

  static async delete(id) {
    const result = await pool.query('DELETE FROM orders WHERE id = $1 RETURNING *', [id]);
    return result.rows[0];
  }

  static async count() {
    const result = await pool.query('SELECT COUNT(*) FROM orders');
    return parseInt(result.rows[0].count, 10);
  }
}

module.exports = Order;
