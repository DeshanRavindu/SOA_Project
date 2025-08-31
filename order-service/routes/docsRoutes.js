const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');

const PORT = process.env.PORT || 4001;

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

const router = Router();
router.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
router.get('/openapi.json', (_req, res) => res.json(swaggerDocument));

module.exports = router;


