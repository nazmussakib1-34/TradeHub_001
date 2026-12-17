const Cart = require("../../model/Cart");

// POST /api/orders/checkout
const checkout = async (req, res) => {
  try {
    const { paymentMethod, shippingAddress } = req.body;

    // 1. Validate payment method
    if (!["COD", "ONLINE"].includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment method",
      });
    }

    // 2. Validate shipping address
    const requiredFields = ["fullName", "phone", "address", "city", "district"];

    for (const field of requiredFields) {
      if (!shippingAddress?.[field]?.trim()) {
        return res.status(400).json({
          success: false,
          message: `${field} is required`,
        });
      }
    }

    // 3. Get user's cart and populate products + categories
    const cart = await Cart.findOne({
      user: req.user._id,
    }).populate({
      path: "items.product",
      select: "name sku images price stock isActive category",
      populate: {
        path: "category",
        select: "isActive",
      },
    });

    if (!cart || cart.items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty",
      });
    }

    // 4. Prepare checkout items
    const checkoutItems = [];
    let itemsPrice = 0;

    for (const item of cart.items) {
      const product = item.product;

      // Product existence check
      if (!product) {
        return res.status(400).json({
          success: false,
          message: "A product in your cart no longer exists",
        });
      }

      // Product active check
      if (!product.isActive) {
        return res.status(400).json({
          success: false,
          message: `${product.name} is currently unavailable`,
        });
      }

      // Category active check
      if (!product.category || !product.category.isActive) {
        return res.status(400).json({
          success: false,
          message: `${product.name} belongs to an unavailable category`,
        });
      }

      // Quantity validation
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
        return res.status(400).json({
          success: false,
          message: `Invalid quantity for ${product.name}`,
        });
      }

      // Stock validation
      if (product.stock < item.quantity) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${product.name}. Available stock: ${product.stock}`,
        });
      }

      // 5. Get current database price
      // Assumption: Product.price is stored in BDT.
      // Convert BDT to paisa for Order calculations.
      const currentPrice = Math.round(Number(product.price) * 100);

      if (!Number.isSafeInteger(currentPrice) || currentPrice < 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid price for ${product.name}`,
        });
      }

      const lineTotal = currentPrice * item.quantity;

      if (!Number.isSafeInteger(lineTotal)) {
        return res.status(400).json({
          success: false,
          message: "Order amount is too large",
        });
      }

      itemsPrice += lineTotal;

      checkoutItems.push({
        product: product._id,
        name: product.name,
        sku: product.sku || null,
        image: product.images?.[0]?.url || "",
        price: currentPrice,
        quantity: item.quantity,
        lineTotal,
      });
    }

    // 6. Calculate shipping charge
    const city = shippingAddress.city.trim().toLowerCase();

    const dhakaCityAreas = ["dhaka", "dhaka city"];

    const shippingPrice = dhakaCityAreas.includes(city) ? 6000 : 13000;

    // 7. Tax and discount are 0 for now
    const taxPrice = 0;
    const discountAmount = 0;

    // 8. Calculate final total
    const totalPrice = itemsPrice + shippingPrice + taxPrice - discountAmount;

    // 9. Return checkout summary
    return res.status(200).json({
      success: true,
      message: "Checkout summary generated successfully",

      data: {
        orderItems: checkoutItems,

        shippingAddress: {
          fullName: shippingAddress.fullName.trim(),
          phone: shippingAddress.phone.trim(),
          address: shippingAddress.address.trim(),
          city: shippingAddress.city.trim(),
          district: shippingAddress.district.trim(),
          postalCode: shippingAddress.postalCode || null,
          country: shippingAddress.country || "Bangladesh",
          deliveryNote: shippingAddress.deliveryNote || null,
        },

        paymentMethod,

        priceDetails: {
          itemsPrice,
          shippingPrice,
          taxPrice,
          discountAmount,
          totalPrice,
          currency: "BDT",
        },
      },
    });
  } catch (error) {
    console.error("Checkout Error:", error);

    return res.status(500).json({
      success: false,
      message: "Checkout failed",
    });
  }
};

module.exports = { checkout };
