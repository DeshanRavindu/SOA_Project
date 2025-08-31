const axios = require('axios');
const Order = require('../models/Order');

const PAYMENTS_SERVICE_URL = process.env.PAYMENTS_SERVICE_URL || 'http://127.0.0.1:4002';
const SHIPPING_SERVICE_URL = process.env.SHIPPING_SERVICE_URL || 'http://127.0.0.1:4003';

async function createOrderSync(req, res) {
  try {
    const { items, amount, currency = 'USD', paymentMethod, address } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items array is required' });
    if (typeof amount !== 'number') return res.status(400).json({ error: 'amount must be a number' });
    if (!paymentMethod) return res.status(400).json({ error: 'paymentMethod is required' });
    if (!address) return res.status(400).json({ error: 'address is required' });

    const order = await Order.create({ items, amount, currency, paymentMethod, address, status: 'processing', paymentStatus: 'initiated' });

    // Payment
    let paymentResponse;
    try {
      paymentResponse = await axios.post(`${PAYMENTS_SERVICE_URL}/payments/charge`, { orderId: order._id.toString(), amount, currency, method: paymentMethod });
    } catch (err) {
      const message = err?.response?.data || { error: 'Payment service error' };
      await Order.findByIdAndUpdate(order._id, { paymentStatus: 'failed', status: 'cancelled' });
      return res.status(502).json({ orderId: order._id, payment: message });
    }

    const paymentData = paymentResponse.data || {};
    if (paymentData.status !== 'succeeded') {
      await Order.findByIdAndUpdate(order._id, { paymentStatus: 'failed', status: 'cancelled' });
      return res.status(402).json({ orderId: order._id, payment: paymentData });
    }

    await Order.findByIdAndUpdate(order._id, { paymentStatus: 'succeeded' });

    // Shipping
    let shippingResponse;
    try {
      shippingResponse = await axios.post(`${SHIPPING_SERVICE_URL}/shipping/ship`, { orderId: order._id.toString(), address });
    } catch (err) {
      const message = err?.response?.data || { error: 'Shipping service error' };
      await Order.findByIdAndUpdate(order._id, { shipmentStatus: 'failed', status: 'processing' });
      return res.status(207).json({ orderId: order._id, payment: paymentData, shipping: message, note: 'Payment succeeded but shipping failed; order remains processing' });
    }

    const shippingData = shippingResponse.data || {};
    await Order.findByIdAndUpdate(order._id, { shipmentStatus: 'created', shipment: shippingData, status: 'fulfilled' });
    const updated = await Order.findById(order._id);
    return res.status(201).json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Internal Server Error', details: String(err?.message || err) });
  }
}

async function createOrderAsyncPersist(req, res, amqpChannel, eventsExchange) {
  try {
    const { items, amount, currency = 'USD', paymentMethod, address } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items array is required' });
    if (typeof amount !== 'number') return res.status(400).json({ error: 'amount must be a number' });
    if (!paymentMethod) return res.status(400).json({ error: 'paymentMethod is required' });
    if (!address) return res.status(400).json({ error: 'address is required' });

    const order = await Order.create({ items, amount, currency, paymentMethod, address, status: 'processing', paymentStatus: 'initiated' });

    const payload = { orderId: order._id.toString(), items, amount, currency, paymentMethod, address, createdAt: new Date().toISOString() };
    amqpChannel.publish(eventsExchange, 'order.created', Buffer.from(JSON.stringify(payload)), { contentType: 'application/json', persistent: true });

    return res.status(202).json({ message: 'Order accepted', orderId: order._id, order });
  } catch (err) {
    return res.status(500).json({ error: 'Internal Server Error', details: String(err?.message || err) });
  }
}

async function getOrderById(req, res) {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: 'Invalid id' });
  }
}

module.exports = { createOrderSync, createOrderAsyncPersist, getOrderById };


