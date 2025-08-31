const { Router } = require('express');
const { placeOrder } = require('../controllers/workflowController');

function buildWorkflowRouter(orderServiceUrl) {
  const router = Router();
  router.post('/workflow/place-order', (req, res) => placeOrder(req, res, orderServiceUrl));
  return router;
}

module.exports = { buildWorkflowRouter };


