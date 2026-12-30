// Tests for the Payment Service. They need no database and no RabbitMQ:
// the Payment model is replaced by a small in-memory version.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const Payment = require('../models/payment');
const app = require('../app');

let server;
let url;
const saved = new Map();

Payment.create = async (orderId, amount, status) => {
  if (saved.has(orderId)) return undefined;
  const payment = { id: `id-${orderId}`, order_id: orderId, amount, status };
  saved.set(orderId, payment);
  return payment;
};
Payment.findByOrderId = async (orderId) => saved.get(orderId);

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => saved.clear());

const pay = (body) => fetch(`${url}/api/payments`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test('health check answers 200', async () => {
  const res = await fetch(`${url}/health`);
  assert.strictEqual(res.status, 200);
});

test('a payment of 10000 succeeds', async () => {
  const res = await pay({ order_id: 'a', amount: 10000 });
  assert.strictEqual(res.status, 201);
  assert.strictEqual((await res.json()).status, 'SUCCESS');
});

test('a payment above 10000 fails', async () => {
  const res = await pay({ order_id: 'b', amount: 10000.01 });
  assert.strictEqual(res.status, 201);
  assert.strictEqual((await res.json()).status, 'FAILED');
});

test('bad input is refused with 400', async () => {
  for (const body of [{}, { order_id: 'c' }, { order_id: 'c', amount: -5 }, { order_id: 'c', amount: '10' }]) {
    const res = await pay(body);
    assert.strictEqual(res.status, 400, JSON.stringify(body));
  }
  assert.strictEqual(saved.size, 0);
});

test('the same request twice gives one payment', async () => {
  await pay({ order_id: 'd', amount: 50 });
  const res = await pay({ order_id: 'd', amount: 50 });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(saved.size, 1);
});

test('another amount for the same order is refused with 409', async () => {
  await pay({ order_id: 'e', amount: 50 });
  const res = await pay({ order_id: 'e', amount: 60 });
  assert.strictEqual(res.status, 409);
});
