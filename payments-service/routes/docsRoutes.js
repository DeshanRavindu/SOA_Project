const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');

const PORT = process.env.PORT || 4002;

const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'Payments Service API',
    version: '1.0.0',
    description: 'Processes payment charges and emits events.'
  },
  servers: [{ url: `http://localhost:${PORT}` }],
  tags: [ { name: 'Health' }, { name: 'Payments' } ],
  components: {
    schemas: {
      ChargeRequest: {
        type: 'object',
        properties: {
          orderId: { type: 'string' },
          amount: { type: 'number' },
          currency: { type: 'string', example: 'USD' },
          method: { type: 'string', example: 'card_visa' }
        },
        required: ['orderId', 'amount', 'method']
      },
      PaymentResponse: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: ['succeeded', 'failed'] },
          transactionId: { type: 'string' },
          currency: { type: 'string' },
          amount: { type: 'number' }
        }
      },
      Problem: {
        type: 'object',
        properties: { error: { type: 'string' }, details: { type: 'string' } }
      }
    }
  },
  paths: {
    '/health': { get: { tags: ['Health'], summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/payments/charge': {
      post: {
        tags: ['Payments'],
        summary: 'Charge payment',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ChargeRequest' },
              example: { orderId: 'ORD123', amount: 25, currency: 'USD', method: 'card_visa' }
            }
          }
        },
        responses: {
          '201': {
            description: 'Charged',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/PaymentResponse' },
                example: { id: 'pay_123', status: 'succeeded', transactionId: 'txn_abc', currency: 'USD', amount: 25 }
              }
            }
          },
          '400': { description: 'Bad Request', content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } }
        }
      }
    }
  }
};

const router = Router();
router.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
router.get('/openapi.json', (_req, res) => res.json(swaggerDocument));

module.exports = router;


