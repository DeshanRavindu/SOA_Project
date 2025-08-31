require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const morgan = require('morgan');
const cors = require('cors');
const amqp = require('amqplib');
const redis = require('redis');
const swaggerUi = require('swagger-ui-express');
const winston = require('winston');
const docsRouter = require('./routes/docsRoutes');
const { requireAuth } = require('./middleware/auth');
const Product = require('./models/Product');
const { buildInventoryRouter } = require('./routes/inventoryRoutes');

// Configure logging
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'inventory-service' },
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error' }),
    new winston.transports.File({ filename: 'combined.log' })
  ]
});

if (process.env.NODE_ENV !== 'production') {
  logger.add(new winston.transports.Console({
    format: winston.format.simple()
  }));
}

const app = express();

// Config
const PORT = process.env.PORT || 4004;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/inventory_service';
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://127.0.0.1:5672';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const EVENTS_EXCHANGE = process.env.EVENTS_EXCHANGE || 'events';
const COMMANDS_EXCHANGE = process.env.COMMANDS_EXCHANGE || 'commands';

let amqpConnection;
let amqpChannel;
let redisClient;

// Middleware
app.use(cors());
app.use(express.json());
app.use(morgan('combined', { stream: { write: message => logger.info(message.trim()) } }));
app.use(requireAuth());

// Swagger/OpenAPI
const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'Inventory Service API',
    version: '1.0.0',
    description: 'Product inventory management with stock tracking and caching'
  },
  servers: [{ url: `http://localhost:${PORT}` }],
  tags: [
    { name: 'Health' },
    { name: 'Products' },
    { name: 'Inventory' }
  ],
  components: {
    schemas: {
      Product: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          productId: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string', enum: ['books', 'electronics', 'clothing', 'home', 'sports', 'other'] },
          price: { type: 'number' },
          currency: { type: 'string' },
          stockQuantity: { type: 'number' },
          reservedQuantity: { type: 'number' },
          availableQuantity: { type: 'number' },
          minStockLevel: { type: 'number' },
          maxStockLevel: { type: 'number' },
          status: { type: 'string', enum: ['active', 'inactive', 'discontinued'] },
          tags: { type: 'array', items: { type: 'string' } },
          images: { type: 'array', items: { type: 'string' } },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      CreateProductRequest: {
        type: 'object',
        properties: {
          productId: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string' },
          price: { type: 'number' },
          currency: { type: 'string' },
          stockQuantity: { type: 'number' },
          minStockLevel: { type: 'number' },
          maxStockLevel: { type: 'number' },
          tags: { type: 'array', items: { type: 'string' } }
        },
        required: ['productId', 'name', 'category', 'price']
      },
      UpdateStockRequest: {
        type: 'object',
        properties: {
          quantity: { type: 'number' },
          operation: { type: 'string', enum: ['add', 'subtract', 'reserve', 'release'] }
        },
        required: ['quantity', 'operation']
      }
    }
  }
};

app.use('/', docsRouter);

// Redis initialization
async function initRedis() {
  try {
    redisClient = redis.createClient({ url: REDIS_URL });
    await redisClient.connect();
    
    redisClient.on('error', (err) => {
      logger.error('Redis Client Error', err);
    });
    
    redisClient.on('connect', () => {
      logger.info('Connected to Redis');
    });
    
    logger.info('Redis initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize Redis:', error);
  }
}

// RabbitMQ initialization
async function startRabbit() {
  const connect = async () => {
    try {
      amqpConnection = await amqp.connect(RABBITMQ_URL);
      amqpConnection.on('close', () => {
        logger.warn('RabbitMQ connection closed. Reconnecting...');
        setTimeout(connect, 3000);
      });
      amqpConnection.on('error', (err) => {
        logger.error('RabbitMQ connection error:', err);
      });
      
      amqpChannel = await amqpConnection.createChannel();
      await amqpChannel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await amqpChannel.assertExchange(COMMANDS_EXCHANGE, 'topic', { durable: true });

      // Listen for inventory commands
      const q = await amqpChannel.assertQueue('inventory-service.commands', { durable: true });
      await amqpChannel.bindQueue(q.queue, COMMANDS_EXCHANGE, 'inventory.*');

      amqpChannel.consume(q.queue, async (msg) => {
        if (!msg) return;
        try {
          const payload = JSON.parse(msg.content.toString());
          const { command, productId, quantity, orderId } = payload;
          
          switch (command) {
            case 'reserve':
              await handleReserveStock(productId, quantity, orderId);
              break;
            case 'release':
              await handleReleaseStock(productId, quantity, orderId);
              break;
            case 'consume':
              await handleConsumeStock(productId, quantity, orderId);
              break;
            default:
              logger.warn('Unknown inventory command:', command);
          }
          
          amqpChannel.ack(msg);
        } catch (err) {
          logger.error('Failed to handle inventory command:', err);
          amqpChannel.nack(msg, false, false);
        }
      });

      logger.info('RabbitMQ ready');
    } catch (err) {
      logger.error('RabbitMQ connect failed. Retrying in 3s...', err.message || err);
      setTimeout(connect, 3000);
    }
  };
  connect();
}

// Handle stock reservation
async function handleReserveStock(productId, quantity, orderId) {
  try {
    const product = await Product.findOne({ productId });
    if (!product) {
      logger.error(`Product ${productId} not found for reservation`);
      return;
    }
    
    if (product.reserveStock(quantity)) {
      await product.save();
      await invalidateCache(`product:${productId}`);
      
      // Publish event
      amqpChannel.publish(EVENTS_EXCHANGE, 'inventory.stock.reserved', Buffer.from(JSON.stringify({
        productId,
        quantity,
        orderId,
        timestamp: new Date().toISOString()
      })));
      
      logger.info(`Stock reserved: ${quantity} for product ${productId}, order ${orderId}`);
    } else {
      logger.warn(`Insufficient stock for reservation: ${productId}, requested: ${quantity}, available: ${product.availableQuantity}`);
      
      // Publish failure event
      amqpChannel.publish(EVENTS_EXCHANGE, 'inventory.stock.reservation.failed', Buffer.from(JSON.stringify({
        productId,
        quantity,
        orderId,
        reason: 'insufficient_stock',
        timestamp: new Date().toISOString()
      })));
    }
  } catch (error) {
    logger.error('Error handling stock reservation:', error);
  }
}

// Handle stock release
async function handleReleaseStock(productId, quantity, orderId) {
  try {
    const product = await Product.findOne({ productId });
    if (!product) {
      logger.error(`Product ${productId} not found for stock release`);
      return;
    }
    
    product.releaseStock(quantity);
    await product.save();
    await invalidateCache(`product:${productId}`);
    
    // Publish event
    amqpChannel.publish(EVENTS_EXCHANGE, 'inventory.stock.released', Buffer.from(JSON.stringify({
      productId,
      quantity,
      orderId,
      timestamp: new Date().toISOString()
    })));
    
    logger.info(`Stock released: ${quantity} for product ${productId}, order ${orderId}`);
  } catch (error) {
    logger.error('Error handling stock release:', error);
  }
}

// Handle stock consumption
async function handleConsumeStock(productId, quantity, orderId) {
  try {
    const product = await Product.findOne({ productId });
    if (!product) {
      logger.error(`Product ${productId} not found for stock consumption`);
      return;
    }
    
    if (product.consumeStock(quantity)) {
      await product.save();
      await invalidateCache(`product:${productId}`);
      
      // Publish event
      amqpChannel.publish(EVENTS_EXCHANGE, 'inventory.stock.consumed', Buffer.from(JSON.stringify({
        productId,
        quantity,
        orderId,
        timestamp: new Date().toISOString()
      })));
      
      logger.info(`Stock consumed: ${quantity} for product ${productId}, order ${orderId}`);
    } else {
      logger.error(`Failed to consume stock: ${productId}, requested: ${quantity}, available: ${product.stockQuantity}`);
    }
  } catch (error) {
    logger.error('Error handling stock consumption:', error);
  }
}

// Cache invalidation helper
async function invalidateCache(pattern) {
  try {
    if (redisClient && redisClient.isReady) {
      const keys = await redisClient.keys(pattern);
      if (keys.length > 0) {
        await redisClient.del(keys);
        logger.debug(`Invalidated cache keys: ${keys.join(', ')}`);
      }
    }
  } catch (error) {
    logger.error('Cache invalidation error:', error);
  }
}

// Health check
app.get('/health', (_req, res) => {
  const health = {
    service: 'InventoryService',
    status: 'ok',
    timestamp: new Date().toISOString(),
    mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    redis: redisClient?.isReady ? 'connected' : 'disconnected',
    rabbitmq: amqpConnection?.connection?.writable ? 'connected' : 'disconnected'
  };
  
  const isHealthy = health.mongo === 'connected' && health.redis === 'connected' && health.rabbitmq === 'connected';
  res.status(isHealthy ? 200 : 503).json(health);
});

// Routes
const getChannel = () => amqpChannel;
const getRedisClient = () => redisClient;
app.use('/', buildInventoryRouter(getChannel, getRedisClient, EVENTS_EXCHANGE));

// Bootstrap
async function start() {
  try {
    await mongoose.connect(MONGODB_URI, { autoIndex: true });
    logger.info('Connected to MongoDB');
    
    await initRedis();
    startRabbit();
    
    app.listen(PORT, () => {
      logger.info(`Inventory Service listening on http://127.0.0.1:${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start Inventory Service:', err);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  if (amqpConnection) await amqpConnection.close();
  if (redisClient) await redisClient.quit();
  if (mongoose.connection) await mongoose.connection.close();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  if (amqpConnection) await amqpConnection.close();
  if (redisClient) await redisClient.quit();
  if (mongoose.connection) await mongoose.connection.close();
  process.exit(0);
});

start();
