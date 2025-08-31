const Shipment = require('../models/Shipment');

async function createShipment(req, res) {
  try {
    const { orderId, address } = req.body || {};
    if (!orderId) return res.status(400).json({ error: 'orderId is required' });
    if (!address) return res.status(400).json({ error: 'address is required' });

    const trackingNumber = `TRK${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const eta = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const shipment = await Shipment.create({ orderId, address, trackingNumber, eta });

    res.status(201).json({
      id: shipment._id,
      trackingNumber: shipment.trackingNumber,
      carrier: shipment.carrier,
      status: shipment.status,
      eta: shipment.eta,
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal Server Error', details: String(err?.message || err) });
  }
}

module.exports = { createShipment };


