require('dotenv').config();
const express = require('express');
const morgan = require('morgan');
const cors = require('cors');
const amqp = require('amqplib');
const axios = require('axios');
const swaggerUi = require('swagger-ui-express');
const { buildWorkflowRouter } = require('./routes/workflowRoutes');
const docsRouter = require('./routes/docsRoutes');
const { requireAuth } = require('./middleware/auth');

const app = express();

const PORT = process.env.PORT || 4010;
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://127.0.0.1:5672';
const EVENTS_EXCHANGE = process.env.EVENTS_EXCHANGE || 'events';
const COMMANDS_EXCHANGE = process.env.COMMANDS_EXCHANGE || 'commands';
const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://127.0.0.1:4001';

let channel;

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));
app.use(requireAuth());

app.use('/', docsRouter);

app.get('/health', (_req, res) => {
  res.json({ service: 'OrchestratorService', status: 'ok', timestamp: new Date().toISOString() });
});

async function startRabbit() {
  const connect = async () => {
    try {
      const conn = await amqp.connect(RABBITMQ_URL);
      conn.on('close', () => {
        console.warn('[Orchestrator] RabbitMQ connection closed. Reconnecting...');
        setTimeout(connect, 3000);
      });
      conn.on('error', () => {});
      channel = await conn.createChannel();
      await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await channel.assertExchange(COMMANDS_EXCHANGE, 'topic', { durable: true });

      // Subscribe to order.created, payment.succeeded, shipment.created
      const q = await channel.assertQueue('orchestrator.events', { durable: true });
      await channel.bindQueue(q.queue, EVENTS_EXCHANGE, 'order.created');
      await channel.bindQueue(q.queue, EVENTS_EXCHANGE, 'payment.succeeded');
      await channel.bindQueue(q.queue, EVENTS_EXCHANGE, 'shipment.created');

      channel.consume(q.queue, async (msg) => {
        if (!msg) return;
        try {
          const routingKey = msg.fields.routingKey;
          const payload = JSON.parse(msg.content.toString());

          if (routingKey === 'order.created') {
            // Send command to payments to charge
            const cmd = {
              orderId: payload.orderId,
              amount: payload.amount,
              currency: payload.currency,
              method: payload.paymentMethod,
            };
            channel.publish(COMMANDS_EXCHANGE, 'payments.charge', Buffer.from(JSON.stringify(cmd)), {
              contentType: 'application/json',
              persistent: true,
            });
          } else if (routingKey === 'payment.succeeded') {
            // Update order payment status
            const updateEvt = {
              orderId: payload.orderId,
              paymentStatus: 'succeeded',
              status: 'processing',
            };
            channel.publish(EVENTS_EXCHANGE, 'order.status.updated', Buffer.from(JSON.stringify(updateEvt)), {
              contentType: 'application/json',
              persistent: true,
            });

            // Enrich with address by querying OrderService
            let address;
            try {
              const { data: order } = await axios.get(`${ORDER_SERVICE_URL}/orders/${payload.orderId}`);
              address = order?.address;
            } catch (e) {
              console.error('[Orchestrator] Failed to fetch order for shipping', e?.message || e);
            }

            const shipCmd = { orderId: payload.orderId, ...(address ? { address } : {}) };
            channel.publish(COMMANDS_EXCHANGE, 'shipping.create', Buffer.from(JSON.stringify(shipCmd)), {
              contentType: 'application/json',
              persistent: true,
            });
          } else if (routingKey === 'shipment.created') {
            // Update order shipment status and overall status
            const updateEvt = {
              orderId: payload.orderId,
              shipmentStatus: 'created',
              status: 'fulfilled',
              shipment: payload,
            };
            channel.publish(EVENTS_EXCHANGE, 'order.status.updated', Buffer.from(JSON.stringify(updateEvt)), {
              contentType: 'application/json',
              persistent: true,
            });
          }

          channel.ack(msg);
        } catch (err) {
          console.error('[Orchestrator] Failed to process event', err);
          channel.nack(msg, false, false);
        }
      });

      console.log('[Orchestrator] RabbitMQ ready');
    } catch (err) {
      console.error('[Orchestrator] RabbitMQ connect failed. Retrying in 3s...', err.message || err);
      setTimeout(connect, 3000);
    }
  };
  connect();
}

async function start() {
  startRabbit();
  app.listen(PORT, () => console.log(`[OrchestratorService] Listening on http://127.0.0.1:${PORT}`));
}

start();

// Routes
app.use('/', buildWorkflowRouter(ORDER_SERVICE_URL));

// Public API: Start PlaceOrder workflow by calling OrderService's async endpoint.
app.post('/workflow/place-order', async (req, res) => {
  try {
    const { items, amount, currency = 'USD', paymentMethod, address } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items array is required' });
    if (typeof amount !== 'number') return res.status(400).json({ error: 'amount must be a number' });
    if (!paymentMethod) return res.status(400).json({ error: 'paymentMethod is required' });
    if (!address) return res.status(400).json({ error: 'address is required' });

    const authHeader = req.headers && req.headers['authorization'];
    const { data } = await axios.post(
      `${ORDER_SERVICE_URL}/orders/async`,
      {
        items,
        amount,
        currency,
        paymentMethod,
        address,
      },
      authHeader ? { headers: { Authorization: authHeader } } : {}
    );

    return res.status(202).json(data);
  } catch (err) {
    const status = err?.response?.status || 502;
    const details = err?.response?.data || String(err?.message || err);
    return res.status(status).json({ error: 'Failed to start workflow', details });
  }
});


