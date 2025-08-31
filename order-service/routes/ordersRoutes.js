const { Router } = require('express');
const { createOrderSync, createOrderAsyncPersist, getOrderById } = require('../controllers/ordersController');

function buildOrdersRouter(getChannel, eventsExchange) {
  const router = Router();
  router.post('/orders', createOrderSync);
  router.post('/orders/async', (req, res) => createOrderAsyncPersist(req, res, getChannel(), eventsExchange));
  router.get('/orders/:id', getOrderById);
  return router;
}

module.exports = { buildOrdersRouter };


