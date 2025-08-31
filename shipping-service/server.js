require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const morgan = require('morgan');
const cors = require('cors');
const amqp = require('amqplib');
const swaggerUi = require('swagger-ui-express');
const docsRouter = require('./routes/docsRoutes');
const { requireAuth } = require('./middleware/auth');
const Shipment = require('./models/Shipment');
const shippingRoutes = require('./routes/shippingRoutes');

const app = express();

// Config
const PORT = process.env.PORT || 4003;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/shipping_service';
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

// Models moved to ./models/Shipment

// RabbitMQ init
async function startRabbit() {
  const connect = async () => {
    try {
      amqpConnection = await amqp.connect(RABBITMQ_URL);
      amqpConnection.on('close', () => {
        console.warn('[ShippingService] RabbitMQ connection closed. Reconnecting...');
        setTimeout(connect, 3000);
      });
      amqpConnection.on('error', () => {});
      amqpChannel = await amqpConnection.createChannel();
      await amqpChannel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await amqpChannel.assertExchange(COMMANDS_EXCHANGE, 'topic', { durable: true });

      // Consume shipping create commands from orchestrator
      const q = await amqpChannel.assertQueue('shipping.create', { durable: true });
      await amqpChannel.bindQueue(q.queue, COMMANDS_EXCHANGE, 'shipping.create');

      amqpChannel.consume(q.queue, async (msg) => {
        if (!msg) return;
        try {
          const cmd = JSON.parse(msg.content.toString());
          const { orderId, address } = cmd || {};
          if (!orderId || !address) throw new Error('Invalid shipping command');

          const trackingNumber = `TRK${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
          const eta = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
          const shipment = await Shipment.create({ orderId, address, trackingNumber, eta });

          const evt = {
            orderId,
            shipmentId: shipment._id.toString(),
            trackingNumber: shipment.trackingNumber,
            carrier: shipment.carrier,
            status: shipment.status,
            eta: shipment.eta,
          };
          amqpChannel.publish(EVENTS_EXCHANGE, 'shipment.created', Buffer.from(JSON.stringify(evt)), {
            contentType: 'application/json',
            persistent: true,
          });
          amqpChannel.ack(msg);
        } catch (err) {
          console.error('[ShippingService] Failed to create shipment', err);
          amqpChannel.nack(msg, false, false);
        }
      });

      console.log('[ShippingService] RabbitMQ ready');
    } catch (err) {
      console.error('[ShippingService] RabbitMQ connect failed. Retrying in 3s...', err.message || err);
      setTimeout(connect, 3000);
    }
  };
  connect();
}

// Health check
app.get('/health', (_req, res) => {
  res.json({ service: 'ShippingService', status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/', shippingRoutes);

// Bootstrap
async function start() {
  try {
    await mongoose.connect(MONGODB_URI, { autoIndex: true });
    console.log(`[ShippingService] Connected to MongoDB`);
    startRabbit();
    app.listen(PORT, () => console.log(`[ShippingService] Listening on http://127.0.0.1:${PORT}`));
  } catch (err) {
    console.error('[ShippingService] Failed to start', err);
    process.exit(1);
  }
}

start();


