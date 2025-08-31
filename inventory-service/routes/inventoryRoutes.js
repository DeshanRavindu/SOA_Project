const express = require('express');
const Product = require('../models/Product');

function buildInventoryRouter(getChannel, getRedisClient, eventsExchange) {
  const router = express.Router();

  // Cache helper functions
  const getCache = async (key) => {
    try {
      const redisClient = getRedisClient();
      if (redisClient && redisClient.isReady) {
        const cached = await redisClient.get(key);
        return cached ? JSON.parse(cached) : null;
      }
    } catch (error) {
      console.error('Cache get error:', error);
    }
    return null;
  };

  const setCache = async (key, data, ttl = 300) => {
    try {
      const redisClient = getRedisClient();
      if (redisClient && redisClient.isReady) {
        await redisClient.setEx(key, ttl, JSON.stringify(data));
      }
    } catch (error) {
      console.error('Cache set error:', error);
    }
  };

  const invalidateCache = async (pattern) => {
    try {
      const redisClient = getRedisClient();
      if (redisClient && redisClient.isReady) {
        const keys = await redisClient.keys(pattern);
        if (keys.length > 0) {
          await redisClient.del(keys);
        }
      }
    } catch (error) {
      console.error('Cache invalidation error:', error);
    }
  };

  // Get all products with pagination and filtering
  router.get('/products', async (req, res) => {
    try {
      const { page = 1, limit = 20, category, status, search, sortBy = 'name', sortOrder = 'asc' } = req.query;
      
      // Build filter
      const filter = {};
      if (category) filter.category = category;
      if (status) filter.status = status;
      if (search) {
        filter.$or = [
          { name: { $regex: search, $options: 'i' } },
          { description: { $regex: search, $options: 'i' } },
          { productId: { $regex: search, $options: 'i' } }
        ];
      }

      // Build sort
      const sort = {};
      sort[sortBy] = sortOrder === 'desc' ? -1 : 1;

      // Check cache first
      const cacheKey = `products:${JSON.stringify({ filter, sort, page, limit })}`;
      const cached = await getCache(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const skip = (page - 1) * limit;
      const products = await Product.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit))
        .select('-__v');

      const total = await Product.countDocuments(filter);
      const totalPages = Math.ceil(total / limit);

      const result = {
        products,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages
        }
      };

      // Cache the result
      await setCache(cacheKey, result, 60); // Cache for 1 minute

      res.json(result);
    } catch (error) {
      console.error('Error fetching products:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Get product by ID with caching
  router.get('/products/:productId', async (req, res) => {
    try {
      const { productId } = req.params;
      
      // Check cache first
      const cacheKey = `product:${productId}`;
      const cached = await getCache(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const product = await Product.findOne({ productId }).select('-__v');
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      // Cache the product
      await setCache(cacheKey, product, 300); // Cache for 5 minutes

      res.json(product);
    } catch (error) {
      console.error('Error fetching product:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Create new product
  router.post('/products', async (req, res) => {
    try {
      const productData = req.body;
      
      // Validate required fields
      if (!productData.productId || !productData.name || !productData.category || !productData.price) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      // Check if product already exists
      const existingProduct = await Product.findOne({ productId: productData.productId });
      if (existingProduct) {
        return res.status(409).json({ error: 'Product with this ID already exists' });
      }

      const product = new Product(productData);
      await product.save();

      // Invalidate related caches
      await invalidateCache('products:*');
      await invalidateCache(`product:${productData.productId}`);

      // Publish event
      const channel = getChannel();
      if (channel) {
        channel.publish(eventsExchange, 'inventory.product.created', Buffer.from(JSON.stringify({
          productId: product.productId,
          name: product.name,
          category: product.category,
          timestamp: new Date().toISOString()
        })));
      }

      res.status(201).json(product);
    } catch (error) {
      console.error('Error creating product:', error);
      if (error.name === 'ValidationError') {
        return res.status(400).json({ error: 'Validation error', details: error.message });
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Update product
  router.put('/products/:productId', async (req, res) => {
    try {
      const { productId } = req.params;
      const updateData = req.body;

      const product = await Product.findOneAndUpdate(
        { productId },
        { ...updateData, updatedAt: new Date() },
        { new: true, runValidators: true }
      ).select('-__v');

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      // Invalidate related caches
      await invalidateCache('products:*');
      await invalidateCache(`product:${productId}`);

      // Publish event
      const channel = getChannel();
      if (channel) {
        channel.publish(eventsExchange, 'inventory.product.updated', Buffer.from(JSON.stringify({
          productId: product.productId,
          timestamp: new Date().toISOString()
        })));
      }

      res.json(product);
    } catch (error) {
      console.error('Error updating product:', error);
      if (error.name === 'ValidationError') {
        return res.status(400).json({ error: 'Validation error', details: error.message });
      }
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Update stock quantity
  router.patch('/products/:productId/stock', async (req, res) => {
    try {
      const { productId } = req.params;
      const { quantity, operation } = req.body;

      if (!quantity || !operation) {
        return res.status(400).json({ error: 'Missing quantity or operation' });
      }

      const product = await Product.findOne({ productId });
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      let success = false;
      switch (operation) {
        case 'add':
          product.stockQuantity += quantity;
          success = true;
          break;
        case 'subtract':
          if (product.stockQuantity >= quantity) {
            product.stockQuantity -= quantity;
            success = true;
          } else {
            return res.status(400).json({ error: 'Insufficient stock' });
          }
          break;
        case 'reserve':
          success = product.reserveStock(quantity);
          break;
        case 'release':
          product.releaseStock(quantity);
          success = true;
          break;
        default:
          return res.status(400).json({ error: 'Invalid operation' });
      }

      if (success) {
        await product.save();
        
        // Invalidate related caches
        await invalidateCache('products:*');
        await invalidateCache(`product:${productId}`);

        // Publish event
        const channel = getChannel();
        if (channel) {
          channel.publish(eventsExchange, 'inventory.stock.updated', Buffer.from(JSON.stringify({
            productId: product.productId,
            operation,
            quantity,
            newStock: product.stockQuantity,
            newReserved: product.reservedQuantity,
            timestamp: new Date().toISOString()
          })));
        }

        res.json(product);
      } else {
        res.status(400).json({ error: 'Operation failed' });
      }
    } catch (error) {
      console.error('Error updating stock:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Delete product
  router.delete('/products/:productId', async (req, res) => {
    try {
      const { productId } = req.params;

      const product = await Product.findOneAndDelete({ productId });
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      // Invalidate related caches
      await invalidateCache('products:*');
      await invalidateCache(`product:${productId}`);

      // Publish event
      const channel = getChannel();
      if (channel) {
        channel.publish(eventsExchange, 'inventory.product.deleted', Buffer.from(JSON.stringify({
          productId: product.productId,
          timestamp: new Date().toISOString()
        })));
      }

      res.json({ message: 'Product deleted successfully' });
    } catch (error) {
      console.error('Error deleting product:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Get low stock products
  router.get('/products/low-stock', async (req, res) => {
    try {
      const { limit = 50 } = req.query;
      
      // Check cache first
      const cacheKey = `low-stock:${limit}`;
      const cached = await getCache(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const products = await Product.findLowStock()
        .limit(parseInt(limit))
        .select('productId name category stockQuantity availableQuantity minStockLevel')
        .sort({ availableQuantity: 1 });

      const result = {
        products,
        count: products.length,
        timestamp: new Date().toISOString()
      };

      // Cache the result
      await setCache(cacheKey, result, 300); // Cache for 5 minutes

      res.json(result);
    } catch (error) {
      console.error('Error fetching low stock products:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Get product categories
  router.get('/categories', async (req, res) => {
    try {
      // Check cache first
      const cacheKey = 'categories';
      const cached = await getCache(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const categories = await Product.distinct('category');
      const result = {
        categories,
        count: categories.length
      };

      // Cache the result
      await setCache(cacheKey, result, 600); // Cache for 10 minutes

      res.json(result);
    } catch (error) {
      console.error('Error fetching categories:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Bulk stock update
  router.post('/products/bulk-stock-update', async (req, res) => {
    try {
      const { updates } = req.body;
      
      if (!Array.isArray(updates) || updates.length === 0) {
        return res.status(400).json({ error: 'Updates array is required' });
      }

      const results = [];
      const channel = getChannel();

      for (const update of updates) {
        const { productId, quantity, operation } = update;
        
        try {
          const product = await Product.findOne({ productId });
          if (!product) {
            results.push({ productId, success: false, error: 'Product not found' });
            continue;
          }

          let success = false;
          switch (operation) {
            case 'add':
              product.stockQuantity += quantity;
              success = true;
              break;
            case 'subtract':
              if (product.stockQuantity >= quantity) {
                product.stockQuantity -= quantity;
                success = true;
              } else {
                results.push({ productId, success: false, error: 'Insufficient stock' });
                continue;
              }
              break;
            default:
              results.push({ productId, success: false, error: 'Invalid operation' });
              continue;
          }

          if (success) {
            await product.save();
            results.push({ productId, success: true, newStock: product.stockQuantity });

            // Publish event
            if (channel) {
              channel.publish(eventsExchange, 'inventory.stock.updated', Buffer.from(JSON.stringify({
                productId: product.productId,
                operation,
                quantity,
                newStock: product.stockQuantity,
                timestamp: new Date().toISOString()
              })));
            }
          }
        } catch (error) {
          results.push({ productId, success: false, error: error.message });
        }
      }

      // Invalidate all product caches
      await invalidateCache('products:*');
      await invalidateCache('product:*');

      res.json({
        message: 'Bulk update completed',
        results,
        summary: {
          total: updates.length,
          successful: results.filter(r => r.success).length,
          failed: results.filter(r => !r.success).length
        }
      });
    } catch (error) {
      console.error('Error in bulk stock update:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}

module.exports = { buildInventoryRouter };
