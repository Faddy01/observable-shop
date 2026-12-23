const express = require('express');
const { validate: isUuid } = require('uuid');
const Order = require('../models/order');
const { getProduct, reduceStock, restoreStock } = require('../services/productService');

const router = express.Router();
const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'SHIPPED', 'CANCELLED'];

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
    res.status(201).json(order);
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
    const order = await Order.updateStatus(req.params.id, status);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const order = await Order.delete(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json({ deleted: order.id });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
