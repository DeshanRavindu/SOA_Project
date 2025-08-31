const mongoose = require('mongoose');

const ShipmentSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true },
    address: { type: Object, required: true },
    carrier: { type: String, default: 'AcmeExpress' },
    trackingNumber: { type: String, required: true },
    status: { type: String, enum: ['created', 'shipped', 'delivered'], default: 'created' },
    eta: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Shipment || mongoose.model('Shipment', ShipmentSchema);


