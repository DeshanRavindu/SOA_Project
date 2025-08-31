require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const morgan = require('morgan');
const cors = require('cors');
const amqp = require('amqplib');
const swaggerUi = require('swagger-ui-express');
const docsRouter = require('./routes/docsRoutes');
const { requireAuth } = require('./middleware/auth');
const paymentsRoutes = require('./routes/paymentsRoutes');
const Payment = require('./models/Payment');

const app = express();

// Config
const PORT = process.env.PORT || 4002;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/payments_service';
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://127.0.0.1:5672';
const EVENTS_EXCHANGE = process.env.EVENTS_EXCHANGE || 'events';
const COMMANDS_EXCHANGE = process.env.COMMANDS_EXCHANGE || 'commands';

let amqpConnection;
let amqpChannel;

// Middleware
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));
app.use(requireAuth());

app.use('/', docsRouter);

// Models moved to ./models/Payment

// RabbitMQ init
async function startRabbit() {
  const connect = async () => {
    try {
      amqpConnection = await amqp.connect(RABBITMQ_URL);
      amqpConnection.on('close', () => {
        console.warn('[PaymentsService] RabbitMQ connection closed. Reconnecting...');
        setTimeout(connect, 3000);
      });
      amqpConnection.on('error', () => {});
      amqpChannel = await amqpConnection.createChannel();
      await amqpChannel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await amqpChannel.assertExchange(COMMANDS_EXCHANGE, 'topic', { durable: true });

      // Consume charge commands from orchestrator
      const q = await amqpChannel.assertQueue('payments.charge', { durable: true });
      await amqpChannel.bindQueue(q.queue, COMMANDS_EXCHANGE, 'payments.charge');

      amqpChannel.consume(q.queue, async (msg) => {
        if (!msg) return;
        try {
          const cmd = JSON.parse(msg.content.toString());
          const { orderId, amount, currency = 'USD', method } = cmd || {};
          if (!orderId || typeof amount !== 'number' || !method) {
            throw new Error('Invalid charge command');
          }
          const transactionId = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
          const payment = await Payment.create({ orderId, amount, currency, method, status: 'succeeded', transactionId });

          const evt = {
            orderId,
            paymentId: payment._id.toString(),
            status: payment.status,
            transactionId: payment.transactionId,
            amount: payment.amount,
            currency: payment.currency,
          };
          amqpChannel.publish(EVENTS_EXCHANGE, 'payment.succeeded', Buffer.from(JSON.stringify(evt)), {
            contentType: 'application/json',
            persistent: true,
          });
          amqpChannel.ack(msg);
        } catch (err) {
          console.error('[PaymentsService] Failed to process payment', err);
          amqpChannel.nack(msg, false, false);
        }
      });

      console.log('[PaymentsService] RabbitMQ ready');
    } catch (err) {
      console.error('[PaymentsService] RabbitMQ connect failed. Retrying in 3s...', err.message || err);
      setTimeout(connect, 3000);
    }
  };
  connect();
}

// Health check
app.get('/health', (_req, res) => {
  res.json({ service: 'PaymentsService', status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/', paymentsRoutes);

// Bootstrap
async function start() {
  try {
    await mongoose.connect(MONGODB_URI, { autoIndex: true });
    console.log(`[PaymentsService] Connected to MongoDB`);
    startRabbit();
    app.listen(PORT, () => console.log(`[PaymentsService] Listening on http://127.0.0.1:${PORT}`));
  } catch (err) {
    console.error('[PaymentsService] Failed to start', err);
    process.exit(1);
  }
}

start();


