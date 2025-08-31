const Payment = require('../models/Payment');

async function chargePayment(req, res) {
  try {
    const { orderId, amount, currency = 'USD', method } = req.body || {};
    if (!orderId) return res.status(400).json({ error: 'orderId is required' });
    if (typeof amount !== 'number') return res.status(400).json({ error: 'amount must be a number' });
    if (!method) return res.status(400).json({ error: 'method is required' });

    const transactionId = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const payment = await Payment.create({ orderId, amount, currency, method, status: 'succeeded', transactionId });

    res.status(201).json({
      id: payment._id,
      status: payment.status,
      transactionId: payment.transactionId,
      currency: payment.currency,
      amount: payment.amount,
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal Server Error', details: String(err?.message || err) });
  }
}

module.exports = { chargePayment };


