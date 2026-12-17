const mongoose = require("mongoose");

const Cart = require("../model/Cart");
const Product = require("../model/Product");

// Check product and category availability
const getAvailableProduct = async (productId) => {
  const product = await Product.findById(productId).populate(
    "category",
    "isActive",
  );

  if (!product) {
    return {
      error: "Product not found",
      statusCode: 404,
    };
  }

  if (!product.isActive || !product.category?.isActive) {
    return {
      error: "This product is currently unavailable",
      statusCode: 400,
    };
  }

  return { product };
};

// Create cart safely if it does not exist
const ensureCart = async (userId) => {
  try {
    await Cart.updateOne(
      { user: userId },
      {
        $setOnInsert: {
          user: userId,
          items: [],
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // Another request may have created the cart simultaneously
    if (error.code !== 11000) {
      throw error;
    }
  }
};

// Get populated cart
const getPopulatedCart = async (userId) => {
  return Cart.findOne({ user: userId }).populate(
    "items.product",
    "name slug price images stock isActive",
  );
};

// 1. Add Product to Cart
// POST /api/cart
const addToCart = async (req, res) => {
  try {
    const { productId, quantity = 1 } = req.body;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Product ID is required",
      });
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be a positive integer",
      });
    }

    const { product, error, statusCode } = await getAvailableProduct(productId);

    if (error) {
      return res.status(statusCode).json({
        success: false,
        message: error,
      });
    }

    if (product.stock < quantity) {
      return res.status(400).json({
        success: false,
        message: `Only ${product.stock} items are available`,
      });
    }

    const userId = req.user._id;

    await ensureCart(userId);

    // Try updating an existing item atomically
    const updateResult = await Cart.updateOne(
      {
        user: userId,
        items: {
          $elemMatch: {
            product: product._id,
            quantity: { $lte: product.stock - quantity },
          },
        },
      },
      {
        $inc: {
          "items.$.quantity": quantity,
        },
        $set: {
          "items.$.price": product.price,
        },
      },
    );

    if (updateResult.modifiedCount === 0) {
      const cart = await Cart.findOne({ user: userId });

      const existingItem = cart.items.find(
        (item) => item.product.toString() === productId,
      );

      if (existingItem) {
        return res.status(400).json({
          success: false,
          message: `Only ${product.stock} items are available`,
        });
      }

      // Add a new item only if the cart has fewer than 100 items
      const addResult = await Cart.updateOne(
        {
          user: userId,
          "items.product": { $ne: product._id },
          "items.99": { $exists: false },
        },
        {
          $push: {
            items: {
              product: product._id,
              quantity,
              price: product.price,
            },
          },
        },
      );

      if (addResult.modifiedCount === 0) {
        const latestCart = await Cart.findOne({ user: userId });

        const itemNowExists = latestCart.items.some(
          (item) => item.product.toString() === productId,
        );

        if (itemNowExists) {
          return res.status(409).json({
            success: false,
            message: "Cart was updated simultaneously. Please try again.",
          });
        }

        return res.status(400).json({
          success: false,
          message: "Cart cannot contain more than 100 unique products",
        });
      }
    }

    const updatedCart = await getPopulatedCart(userId);

    return res.status(200).json({
      success: true,
      message: "Product added to cart successfully",
      cart: updatedCart,
    });
  } catch (error) {
    console.error("Add To Cart Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

// 2. Get My Cart
// GET /api/cart
const getMyCart = async (req, res) => {
  try {
    const cart = await getPopulatedCart(req.user._id);

    return res.status(200).json({
      success: true,
      message: cart?.items.length
        ? "Cart fetched successfully"
        : "Your cart is empty",
      cart: cart || { items: [] },
    });
  } catch (error) {
    console.error("Get Cart Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

// 3. Update Cart Item Quantity
// PATCH /api/cart/:productId
const updateCartItem = async (req, res) => {
  try {
    const { productId } = req.params;
    const { quantity } = req.body;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Product ID",
      });
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be a positive integer",
      });
    }

    const { product, error, statusCode } = await getAvailableProduct(productId);

    if (error) {
      return res.status(statusCode).json({
        success: false,
        message: error,
      });
    }

    if (quantity > product.stock) {
      return res.status(400).json({
        success: false,
        message: `Only ${product.stock} items are available`,
      });
    }

    const result = await Cart.updateOne(
      {
        user: req.user._id,
        items: {
          $elemMatch: {
            product: product._id,
          },
        },
      },
      {
        $set: {
          "items.$.quantity": quantity,
          "items.$.price": product.price,
        },
      },
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found in your cart",
      });
    }

    const cart = await getPopulatedCart(req.user._id);

    return res.status(200).json({
      success: true,
      message: "Cart quantity updated successfully",
      cart,
    });
  } catch (error) {
    console.error("Update Cart Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

// 4. Remove Product from Cart
// DELETE /api/cart/:productId
const removeCartItem = async (req, res) => {
  try {
    const { productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Product ID",
      });
    }

    const result = await Cart.updateOne(
      {
        user: req.user._id,
        "items.product": productId,
      },
      {
        $pull: {
          items: {
            product: productId,
          },
        },
      },
    );

    if (result.modifiedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found in your cart",
      });
    }

    const cart = await getPopulatedCart(req.user._id);

    return res.status(200).json({
      success: true,
      message: "Product removed from cart successfully",
      cart,
    });
  } catch (error) {
    console.error("Remove Cart Item Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

// 5. Clear Entire Cart
// DELETE /api/cart
const clearCart = async (req, res) => {
  try {
    const result = await Cart.updateOne(
      { user: req.user._id },
      {
        $set: {
          items: [],
        },
      },
    );

    return res.status(200).json({
      success: true,
      message: result.matchedCount
        ? "Cart cleared successfully"
        : "Cart is already empty",
      cart: { items: [] },
    });
  } catch (error) {
    console.error("Clear Cart Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

module.exports = {
  addToCart,
  getMyCart,
  updateCartItem,
  removeCartItem,
  clearCart,
};
