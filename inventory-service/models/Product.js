const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  productId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  category: {
    type: String,
    required: true,
    enum: ['books', 'electronics', 'clothing', 'home', 'sports', 'other']
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  currency: {
    type: String,
    default: 'USD',
    enum: ['USD', 'EUR', 'GBP', 'JPY']
  },
  stockQuantity: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  reservedQuantity: {
    type: Number,
    default: 0,
    min: 0
  },
  availableQuantity: {
    type: Number,
    default: 0,
    min: 0
  },
  minStockLevel: {
    type: Number,
    default: 10,
    min: 0
  },
  maxStockLevel: {
    type: Number,
    min: 0
  },
  supplier: {
    name: String,
    contact: String,
    leadTime: Number // in days
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'discontinued'],
    default: 'active'
  },
  tags: [String],
  images: [String],
  specifications: mongoose.Schema.Types.Mixed,
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Virtual for available quantity
productSchema.virtual('availableQuantity').get(function() {
  return Math.max(0, this.stockQuantity - this.reservedQuantity);
});

// Pre-save middleware to update available quantity
productSchema.pre('save', function(next) {
  this.availableQuantity = Math.max(0, this.stockQuantity - this.reservedQuantity);
  this.updatedAt = new Date();
  next();
});

// Method to reserve stock
productSchema.methods.reserveStock = function(quantity) {
  if (this.availableQuantity >= quantity) {
    this.reservedQuantity += quantity;
    return true;
  }
  return false;
};

// Method to release reserved stock
productSchema.methods.releaseStock = function(quantity) {
  this.reservedQuantity = Math.max(0, this.reservedQuantity - quantity);
  return true;
};

// Method to consume stock
productSchema.methods.consumeStock = function(quantity) {
  if (this.stockQuantity >= quantity) {
    this.stockQuantity -= quantity;
    this.reservedQuantity = Math.max(0, this.reservedQuantity - quantity);
    return true;
  }
  return false;
};

// Static method to find low stock products
productSchema.statics.findLowStock = function() {
  return this.find({
    $expr: {
      $lte: ['$availableQuantity', '$minStockLevel']
    },
    status: 'active'
  });
};

// Indexes for better performance
productSchema.index({ category: 1, status: 1 });
productSchema.index({ price: 1 });
productSchema.index({ 'supplier.name': 1 });

module.exports = mongoose.model('Product', productSchema);
