// RabbitMQ connection: durable queues, and a new connection if this one is lost
const amqp = require('amqplib');

const URL = process.env.RABBITMQ_URL || 'amqp://shop:shop-dev-password@localhost:5672';
const WAIT_MS = 5000;
const QUEUES = { requests: 'payment.requests', results: 'payment.results' };
let channel = null;

async function connect(queue, handle) {
  let connection;
  try {
    connection = await amqp.connect(URL);
    connection.on('error', (err) => console.error(`RabbitMQ error: ${err.message}`));
    const ch = await connection.createConfirmChannel();
    ch.on('error', (err) => console.error(`RabbitMQ channel error: ${err.message}`));
    ch.on('close', () => connection.close().catch(() => {}));
    await ch.assertQueue(QUEUES.requests, { durable: true });
    await ch.assertQueue(QUEUES.results, { durable: true });
    await ch.prefetch(1);
    await ch.consume(queue, async (msg) => {
      if (!msg) return;
      try {
        await handle(JSON.parse(msg.content.toString()));
        ch.ack(msg);
      } catch (err) {
        console.error(`Message from ${queue} failed, will try again: ${err.message}`);
        // Put it back after a pause. If the connection is gone, RabbitMQ does that itself.
        setTimeout(() => { try { ch.nack(msg); } catch (e) { /* channel closed */ } }, WAIT_MS);
      }
    });
    connection.on('close', () => {
      channel = null;
      setTimeout(() => connect(queue, handle), WAIT_MS);
    });
    channel = ch;
    console.log(`Connected to RabbitMQ, listening on ${queue}`);
  } catch (err) {
    console.error(`RabbitMQ not available: ${err.message}`);
    if (connection) await connection.close().catch(() => {});
    setTimeout(() => connect(queue, handle), WAIT_MS);
  }
}

// Resolves only after RabbitMQ has confirmed that it has the message
async function publish(queue, data) {
  if (!channel) throw new Error('not connected to RabbitMQ');
  channel.sendToQueue(queue, Buffer.from(JSON.stringify(data)), { persistent: true, contentType: 'application/json' });
  await channel.waitForConfirms();
}

module.exports = { connect, publish, QUEUES };
