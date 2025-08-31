const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');

const PORT = process.env.PORT || 4010;

const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'Orchestrator Service API',
    version: '1.0.0',
    description: 'Centralized BPEL-style orchestration using RabbitMQ topics.'
  },
  servers: [{ url: `http://localhost:${PORT}` }],
  tags: [ { name: 'Health' }, { name: 'Workflow' } ],
  components: {
    schemas: {
      OrderCreated: { type: 'object', properties: { orderId: { type: 'string' } } },
      PaymentSucceeded: { type: 'object', properties: { orderId: { type: 'string' }, transactionId: { type: 'string' } } },
      ShipmentCreated: { type: 'object', properties: { orderId: { type: 'string' }, trackingNumber: { type: 'string' } } },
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
          order: { type: 'object' }
        }
      },
      Problem: { type: 'object', properties: { error: { type: 'string' }, details: { type: 'string' } } }
    }
  },
  paths: {
    '/health': { get: { tags: ['Health'], summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/workflow/place-order': {
      post: {
        tags: ['Workflow'],
        summary: 'Start PlaceOrder workflow (async) via Orchestrator',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateOrderRequest' }, example: { items: [{ productId: 'p1', name: 'Product 1', quantity: 1, price: 25 }], amount: 25, currency: 'USD', paymentMethod: 'card_visa', address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' } } } }
        },
        responses: {
          '202': { description: 'Accepted', content: { 'application/json': { schema: { $ref: '#/components/schemas/AsyncOrderResponse' }, example: { message: 'Order accepted', orderId: '64f0ab12cd34ef56ab789012', order: { _id: '64f0ab12cd34ef56ab789012' } } } } },
          '400': { description: 'Bad Request', content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } },
          '502': { description: 'Upstream error' }
        }
      }
    }
  }
};

const router = Router();
router.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
router.get('/openapi.json', (_req, res) => res.json(swaggerDocument));

module.exports = router;


