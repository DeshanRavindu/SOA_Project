require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const morgan = require('morgan');
const cors = require('cors');
const axios = require('axios');
const amqp = require('amqplib');
const swaggerUi = require('swagger-ui-express');
const docsRouter = require('./routes/docsRoutes');
const { requireAuth } = require('./middleware/auth');
const Order = require('./models/Order');
const { buildOrdersRouter } = require('./routes/ordersRoutes');

const app = express();

// Config
const PORT = process.env.PORT || 4001;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/order_service';
const PAYMENTS_SERVICE_URL = process.env.PAYMENTS_SERVICE_URL || 'http://127.0.0.1:4002';
const SHIPPING_SERVICE_URL = process.env.SHIPPING_SERVICE_URL || 'http://127.0.0.1:4003';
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

// Swagger/OpenAPI
const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'Order Service API',
    version: '1.0.0',
    description: 'Order management with synchronous and asynchronous (BPEL-style) flows.'
  },
  servers: [{ url: `http://localhost:${PORT}` }],
  tags: [
    { name: 'Health' },
    { name: 'Orders' }
  ],
  components: {
    schemas: {
      OrderItem: {
        type: 'object',
        properties: {
          productId: { type: 'string' },
          name: { type: 'string' },
          quantity: { type: 'integer', minimum: 1 },
          price: { type: 'number', minimum: 0 }
        },
        required: ['productId', 'name', 'quantity', 'price']
      },
      Address: {
        type: 'object',
        properties: {
          line1: { type: 'string' },
          city: { type: 'string' },
          postalCode: { type: 'string' },
          country: { type: 'string' }
        },
        required: ['line1', 'city', 'country']
      },
      Shipment: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          trackingNumber: { type: 'string' },
          carrier: { type: 'string' },
          status: { type: 'string', enum: ['created', 'shipped', 'delivered'] },
          eta: { type: 'string', format: 'date-time' }
        }
      },
      Order: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          items: { type: 'array', items: { $ref: '#/components/schemas/OrderItem' } },
          amount: { type: 'number' },
          currency: { type: 'string' },
          paymentMethod: { type: 'string' },
          address: { $ref: '#/components/schemas/Address' },
          paymentStatus: { type: 'string', enum: ['pending', 'initiated', 'succeeded', 'failed'] },
          shipmentStatus: { type: 'string', enum: ['pending', 'created', 'shipped', 'failed'] },
          status: { type: 'string', enum: ['pending', 'processing', 'fulfilled', 'cancelled'] },
          shipment: { $ref: '#/components/schemas/Shipment' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      CreateOrderRequest: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/OrderItem' } },
          amount: { type: 'number' },
          currency: { type: 'string', example: 'USD' },
          paymentMethod: { type: 'string', example: 'card_visa' },
          address: { $ref: '#/components/schemas/Address' }
        },
        required: ['items', 'amount', 'paymentMethod', 'address']
      },
      AsyncOrderResponse: {
        type: 'object',
        properties: {
          message: { type: 'string', example: 'Order accepted' },
          orderId: { type: 'string' },
          order: { $ref: '#/components/schemas/Order' }
        }
      },
      Problem: {
        type: 'object',
        properties: { error: { type: 'string' }, details: { type: 'string' } }
      }
    }
  },
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Health check',
        responses: { '200': { description: 'OK' } }
      }
    },
    '/orders': {
      post: {
        tags: ['Orders'],
        summary: 'Create order synchronously (charge + ship)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateOrderRequest' },
              example: {
                items: [
                  { productId: 'p1', name: 'Product 1', quantity: 1, price: 25 }
                ],
                amount: 25,
                currency: 'USD',
                paymentMethod: 'card_visa',
                address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' }
              }
            }
          }
        },
        responses: {
          '201': {
            description: 'Created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Order' },
                example: {
                  _id: '64f0ab12cd34ef56ab789012',
                  items: [
                    { productId: 'p1', name: 'Product 1', quantity: 1, price: 25, _id: '64f0ab...' }
                  ],
                  amount: 25,
                  currency: 'USD',
                  paymentMethod: 'card_visa',
                  address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' },
                  paymentStatus: 'succeeded',
                  shipmentStatus: 'created',
                  status: 'fulfilled',
                  shipment: {
                    id: '64f0ac...',
                    trackingNumber: 'TRK1693412345ABCD',
                    carrier: 'AcmeExpress',
                    status: 'created',
                    eta: '2025-09-04T10:00:00.000Z'
                  },
                  createdAt: '2025-08-30T10:00:00.000Z',
                  updatedAt: '2025-08-30T10:00:01.000Z',
                }
              }
            }
          },
          '400': { description: 'Bad Request', content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } },
          '502': { description: 'Payment error' }
        }
      }
    },
    '/orders/async': {
      post: {
        tags: ['Orders'],
        summary: 'Create order asynchronously (BPEL-style orchestrated)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateOrderRequest' },
              example: {
                items: [
                  { productId: 'p1', name: 'Product 1', quantity: 1, price: 25 }
                ],
                amount: 25,
                currency: 'USD',
                paymentMethod: 'card_visa',
                address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' }
              }
            }
          }
        },
        responses: {
          '202': {
            description: 'Accepted',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AsyncOrderResponse' },
                example: {
                  message: 'Order accepted',
                  orderId: '64f0ab12cd34ef56ab789012',
                  order: {
                    _id: '64f0ab12cd34ef56ab789012',
                    items: [
                      { productId: 'p1', name: 'Product 1', quantity: 1, price: 25, _id: '64f0ab...' }
                    ],
                    amount: 25,
                    currency: 'USD',
                    paymentMethod: 'card_visa',
                    address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' },
                    paymentStatus: 'initiated',
                    shipmentStatus: 'pending',
                    status: 'processing',
                    createdAt: '2025-08-30T10:00:00.000Z',
                    updatedAt: '2025-08-30T10:00:00.000Z'
                  }
                }
              }
            }
          },
          '400': { description: 'Bad Request', content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } }
        }
      }
    },
    '/orders/{id}': {
      get: {
        tags: ['Orders'],
        summary: 'Get order by id',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Order' },
                example: {
                  _id: '64f0ab12cd34ef56ab789012',
                  items: [
                    { productId: 'p1', name: 'Product 1', quantity: 1, price: 25, _id: '64f0ab...' }
                  ],
                  amount: 25,
                  currency: 'USD',
                  paymentMethod: 'card_visa',
                  address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' },
                  paymentStatus: 'succeeded',
                  shipmentStatus: 'created',
                  status: 'fulfilled',
                  shipment: {
                    id: '64f0ac...',
                    trackingNumber: 'TRK1693412345ABCD',
                    carrier: 'AcmeExpress',
                    status: 'created',
                    eta: '2025-09-04T10:00:00.000Z'
                  },
                  createdAt: '2025-08-30T10:00:00.000Z',
                  updatedAt: '2025-08-30T10:00:01.000Z'
                }
              }
            }
          },
          '404': { description: 'Not Found' }
        }
      }
    }
  },
  'x-examples': {
    CreateOrderRequest: {
      items: [{ productId: 'p1', name: 'Product 1', quantity: 1, price: 25 }],
      amount: 25,
      currency: 'USD',
      paymentMethod: 'card_visa',
      address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' }
    }
  }
};
app.use('/', docsRouter);

// Models moved to ./models/Order

// RabbitMQ init
async function startRabbit() {
  const connect = async () => {
    try {
      amqpConnection = await amqp.connect(RABBITMQ_URL);
      amqpConnection.on('close', () => {
        console.warn('[OrderService] RabbitMQ connection closed. Reconnecting...');
        setTimeout(connect, 3000);
      });
      amqpConnection.on('error', () => {});
      amqpChannel = await amqpConnection.createChannel();
      await amqpChannel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await amqpChannel.assertExchange(COMMANDS_EXCHANGE, 'topic', { durable: true });

      // Listen for order status updates from orchestrator
      const q = await amqpChannel.assertQueue('order-service.status.updates', { durable: true });
      await amqpChannel.bindQueue(q.queue, EVENTS_EXCHANGE, 'order.status.updated');

      amqpChannel.consume(q.queue, async (msg) => {
        if (!msg) return;
        try {
          const payload = JSON.parse(msg.content.toString());
          const { orderId, paymentStatus, shipmentStatus, status, shipment } = payload || {};
          if (orderId) {
            await Order.findByIdAndUpdate(orderId, {
              ...(paymentStatus ? { paymentStatus } : {}),
              ...(shipmentStatus ? { shipmentStatus } : {}),
              ...(status ? { status } : {}),
              ...(shipment ? { shipment } : {}),
            });
          }
          amqpChannel.ack(msg);
        } catch (err) {
          console.error('[OrderService] Failed to handle order.status.updated', err);
          // nack and requeue false to avoid poison messages
          amqpChannel.nack(msg, false, false);
        }
      });

      console.log('[OrderService] RabbitMQ ready');
    } catch (err) {
      console.error('[OrderService] RabbitMQ connect failed. Retrying in 3s...', err.message || err);
      setTimeout(connect, 3000);
    }
  };
  connect();
}

// Health check
app.get('/health', (_req, res) => {
  res.json({ service: 'OrderService', status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
const getChannel = () => amqpChannel;
app.use('/', buildOrdersRouter(getChannel, EVENTS_EXCHANGE));

// Bootstrap
async function start() {
  try {
    await mongoose.connect(MONGODB_URI, { autoIndex: true });
    console.log(`[OrderService] Connected to MongoDB`);
    startRabbit();
    app.listen(PORT, () => console.log(`[OrderService] Listening on http://127.0.0.1:${PORT}`));
  } catch (err) {
    console.error('[OrderService] Failed to start', err);
    process.exit(1);
  }
}

start();


