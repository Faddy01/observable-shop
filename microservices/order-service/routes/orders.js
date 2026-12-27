const express = require('express');
const { validate: isUuid } = require('uuid');
const Order = require('../models/order');
const { getProduct, reduceStock, restoreStock } = require('../services/productService');
const { createPayment } = require('../services/paymentService');
const { publish, QUEUES } = require('../services/queue');
const { temporary } = require('../services/retry');

const router = express.Router();
const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'SHIPPED', 'CANCELLED'];

// Orders in these states still hold stock in the Product Service
const HOLDS_STOCK = ['PENDING', 'CONFIRMED'];
// Status changes allowed by hand. CONFIRMED is set only by a successful payment.
// SHIPPED and CANCELLED are final.
const ALLOWED_CHANGES = {
  PENDING: ['CANCELLED'],
  CONFIRMED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: [],
  CANCELLED: [],
};

// Mark the order as cancelled and give its stock back.
// Returns null if another request changed the order first.
async function cancelOrder(order) {
  const cancelled = await Order.updateStatus(order.id, 'CANCELLED', order.status);
  if (!cancelled) return null;
  try {
    await restoreStock(order.product_id, order.quantity);
  } catch (err) {
    // Stock was not returned, so put the old status back
    await Order.updateStatus(order.id, order.status, 'CANCELLED');
    throw err;
  }
  return cancelled;
}

// An ID that is not a valid UUID cannot match any order, so answer 404
router.param('id', (req, res, next, id) => {
  if (!isUuid(id)) return res.status(404).json({ error: 'Order not found' });
  next();
});

router.get('/', async (req, res, next) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 10;
    const offset = parseInt(req.query.offset, 10) || 0;
    const orders = await Order.findAll(limit, offset);
    const total = await Order.count();
    res.json({ total, orders });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { product_id, quantity } = req.body;
    if (!product_id || !Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ error: 'product_id and a positive quantity are required' });
    }
    const product = await getProduct(product_id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    if (product.stock < quantity) return res.status(409).json({ error: 'Not enough stock' });

    const totalPrice = (Number(product.price) * quantity).toFixed(2);
    const reserved = await reduceStock(product_id, quantity);
    if (!reserved) return res.status(409).json({ error: 'Not enough stock' });

    let order;
    try {
      order = await Order.create(product_id, quantity, totalPrice);
    } catch (err) {
      await restoreStock(product_id, quantity);
      throw err;
    }

    let payment;
    try {
      payment = await createPayment(order.id, Number(order.total_price));
    } catch (err) {
      // Payment Service not reachable: the order stays PENDING and keeps its stock.
      // The payment request waits in RabbitMQ until the Payment Service takes it.
      console.error(`Payment failed to start: ${err.message}`);
      if (temporary(err)) {
        try {
          await publish(QUEUES.requests, { order_id: order.id, amount: Number(order.total_price) });
          console.log(`Payment for order ${order.id} is queued`);
        } catch (queueErr) {
          console.error(`Payment for order ${order.id} could not be queued: ${queueErr.message}`);
        }
      }
      return res.status(201).json(order);
    }
    const updated = payment.status === 'SUCCESS'
      ? await Order.updateStatus(order.id, 'CONFIRMED', 'PENDING')
      : await cancelOrder(order);
    res.status(201).json(updated || order);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${ORDER_STATUSES.join(', ')}` });
    }
    const current = await Order.findById(req.params.id);
    if (!current) return res.status(404).json({ error: 'Order not found' });
    if (current.status === status) return res.json(current);
    if (!(ALLOWED_CHANGES[current.status] || []).includes(status)) {
      return res.status(409).json({ error: `A ${current.status} order cannot become ${status}` });
    }
    const order = status === 'CANCELLED'
      ? await cancelOrder(current)
      : await Order.updateStatus(current.id, status, current.status);
    if (!order) return res.status(409).json({ error: 'Order was changed, please try again' });
    res.json(order);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const current = await Order.findById(req.params.id);
    if (!current) return res.status(404).json({ error: 'Order not found' });
    if (HOLDS_STOCK.includes(current.status) && !(await cancelOrder(current))) {
      return res.status(409).json({ error: 'Order was changed, please try again' });
    }
    const order = await Order.delete(current.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json({ deleted: order.id });
  } catch (err) {
    next(err);
  }
});

// Result of a queued payment, sent back by the Payment Service
async function applyPaymentResult({ order_id: id, status }) {
  if (!isUuid(id) || !['SUCCESS', 'FAILED'].includes(status)) return;
  const order = await Order.findById(id);
  if (!order || order.status !== 'PENDING') {
    console.log(`Payment result for order ${id} ignored: the order is not waiting for payment`);
    return;
  }
  const updated = status === 'SUCCESS'
    ? await Order.updateStatus(id, 'CONFIRMED', 'PENDING')
    : await cancelOrder(order);
  if (updated) console.log(`Order ${id} is now ${updated.status}`);
}

module.exports = router;
module.exports.applyPaymentResult = applyPaymentResult;
