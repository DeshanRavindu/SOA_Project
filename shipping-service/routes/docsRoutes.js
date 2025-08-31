const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');

const PORT = process.env.PORT || 4003;

const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'Shipping Service API',
    version: '1.0.0',
    description: 'Creates shipments for fulfilled, paid orders.'
  },
  servers: [{ url: `http://localhost:${PORT}` }],
  tags: [ { name: 'Health' }, { name: 'Shipping' } ],
  components: {
    schemas: {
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
      ShipRequest: {
        type: 'object',
        properties: { orderId: { type: 'string' }, address: { $ref: '#/components/schemas/Address' } },
        required: ['orderId', 'address']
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
      Problem: { type: 'object', properties: { error: { type: 'string' }, details: { type: 'string' } } }
    }
  },
  paths: {
    '/health': { get: { tags: ['Health'], summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/shipping/ship': {
      post: {
        tags: ['Shipping'],
        summary: 'Create shipment',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ShipRequest' },
              example: { orderId: 'ORD123', address: { line1: '123 Main', city: 'NYC', postalCode: '10001', country: 'US' } }
            }
          }
        },
        responses: {
          '201': {
            description: 'Created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Shipment' },
                example: { id: 'shp_123', trackingNumber: 'TRK1693412345ABCD', carrier: 'AcmeExpress', status: 'created', eta: '2025-09-04T10:00:00.000Z' }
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


