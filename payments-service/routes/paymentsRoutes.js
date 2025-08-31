const { Router } = require('express');
const { chargePayment } = require('../controllers/paymentsController');

const router = Router();

router.post('/payments/charge', chargePayment);

module.exports = router;


