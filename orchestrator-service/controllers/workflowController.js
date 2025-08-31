const axios = require('axios');

async function placeOrder(req, res, orderServiceUrl) {
  try {
    const { items, amount, currency = 'USD', paymentMethod, address } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items array is required' });
    if (typeof amount !== 'number') return res.status(400).json({ error: 'amount must be a number' });
    if (!paymentMethod) return res.status(400).json({ error: 'paymentMethod is required' });
    if (!address) return res.status(400).json({ error: 'address is required' });

    const authHeader = req.headers && req.headers['authorization'];
    const { data } = await axios.post(
      `${orderServiceUrl}/orders/async`,
      { items, amount, currency, paymentMethod, address },
      authHeader ? { headers: { Authorization: authHeader } } : {}
    );
    return res.status(202).json(data);
  } catch (err) {
    const status = err?.response?.status || 502;
    const details = err?.response?.data || String(err?.message || err);
    return res.status(status).json({ error: 'Failed to start workflow', details });
  }
}

module.exports = { placeOrder };


