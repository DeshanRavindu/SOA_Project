const { Router } = require('express');
const { createShipment } = require('../controllers/shippingController');

const router = Router();

router.post('/shipping/ship', createShipment);

module.exports = router;


