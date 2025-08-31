const mongoose = require('mongoose');

const OrderSchema = new mongoose.Schema(
  {
    items: [
      {
        productId: { type: String, required: true },
        name: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
        price: { type: Number, required: true, min: 0 },
      },
    ],
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'USD' },
    paymentMethod: { type: String, required: true },
    address: { type: Object, required: true },
    paymentStatus: {
      type: String,
      enum: ['pending', 'initiated', 'succeeded', 'failed'],
      default: 'pending',
    },
    shipmentStatus: {
      type: String,
      enum: ['pending', 'created', 'shipped', 'failed'],
      default: 'pending',
    },
    shipment: { type: Object },
    status: {
      type: String,
      enum: ['pending', 'processing', 'fulfilled', 'cancelled'],
      default: 'pending',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Order || mongoose.model('Order', OrderSchema);


