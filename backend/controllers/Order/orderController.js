const mongoose = require("mongoose");
const crypto = require("crypto");

const Cart = require("../../model/Cart");
const Order = require("../../model/Order");
const Product = require("../../model/Product");
const Payment = require("../../model/Payment");

const placeOrder = async (req, res) => {
  const session = await mongoose.startSession();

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
      if (
        typeof shippingAddress?.[field] !== "string" ||
        !shippingAddress[field].trim()
      ) {
        return res.status(400).json({
          success: false,
          message: `${field} is required`,
        });
      }
    }

    let createdOrder;

    // 3. Start MongoDB transaction
    await session.withTransaction(async () => {
      // Get customer's cart
      const cart = await Cart.findOne({
        user: req.user._id,
      })
        .session(session)
        .populate({
          path: "items.product",
          select: "name sku images price stock isActive category",
          populate: {
            path: "category",
            select: "isActive",
          },
        });

      if (!cart || cart.items.length === 0) {
        const error = new Error("Your cart is empty");
        error.statusCode = 400;
        throw error;
      }

      const orderItems = [];
      let itemsPrice = 0;

      // 4. Validate each product and update stock
      for (const item of cart.items) {
        const product = item.product;

        if (!product) {
          const error = new Error("A product in your cart no longer exists");
          error.statusCode = 400;
          throw error;
        }

        if (!product.isActive) {
          const error = new Error(`${product.name} is currently unavailable`);
          error.statusCode = 400;
          throw error;
        }

        if (!product.category || !product.category.isActive) {
          const error = new Error(
            `${product.name} belongs to an unavailable category`,
          );
          error.statusCode = 400;
          throw error;
        }

        if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
          const error = new Error(`Invalid quantity for ${product.name}`);
          error.statusCode = 400;
          throw error;
        }

        // Order schema requires an image
        const image = product.images?.[0]?.url;

        if (!image) {
          const error = new Error(`${product.name} has no product image`);
          error.statusCode = 400;
          throw error;
        }

        // Product.price is assumed to be stored in BDT.
        // Convert BDT to paisa.
        const price = Math.round(Number(product.price) * 100);

        if (!Number.isSafeInteger(price) || price < 0) {
          const error = new Error(`Invalid price for ${product.name}`);
          error.statusCode = 400;
          throw error;
        }

        const lineTotal = price * item.quantity;

        if (!Number.isSafeInteger(lineTotal)) {
          const error = new Error("Order amount is too large");
          error.statusCode = 400;
          throw error;
        }

        // Atomic stock deduction
        const stockUpdate = await Product.updateOne(
          {
            _id: product._id,
            stock: { $gte: item.quantity },
            isActive: true,
          },
          {
            $inc: {
              stock: -item.quantity,
            },
          },
          { session },
        );

        if (stockUpdate.modifiedCount !== 1) {
          const error = new Error(`Insufficient stock for ${product.name}`);
          error.statusCode = 400;
          throw error;
        }

        orderItems.push({
          product: product._id,
          name: product.name,
          sku: product.sku || null,
          image,
          price,
          quantity: item.quantity,
          lineTotal,
        });

        itemsPrice += lineTotal;

        if (!Number.isSafeInteger(itemsPrice)) {
          const error = new Error("Order amount is too large");
          error.statusCode = 400;
          throw error;
        }
      }

      // 5. Calculate shipping charge
      // Exact "Dhaka City" value gets the Dhaka City rate.
      const city = shippingAddress.city.trim().toLowerCase();

      const totalQuantity = cart.items.reduce(
        (total, item) => total + item.quantity,
        0,
      );

      const deliveryChargePerParcel = city === "dhaka city" ? 6000 : 13000;

      const shippingPrice = deliveryChargePerParcel * totalQuantity;
      const taxPrice = 0;
      const discountAmount = 0;

      const totalPrice = itemsPrice + shippingPrice + taxPrice - discountAmount;

      // 6. Determine order status
      const orderStatus =
        paymentMethod === "COD" ? "placed" : "pending_payment";

      // 7. Generate order number
      const orderNumber = `ORD-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

      // 8. Create order
      const [order] = await Order.create(
        [
          {
            orderNumber,
            user: req.user._id,
            orderItems,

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
            paymentStatus: "pending",
            orderStatus,

            itemsPrice,
            shippingPrice,
            taxPrice,
            discountAmount,
            totalPrice,
            currency: "BDT",

            reservationStatus: "reserved",
            reservedAt: new Date(),

            reservationExpiresAt:
              paymentMethod === "ONLINE"
                ? new Date(Date.now() + 15 * 60 * 1000)
                : null,

            statusHistory: [
              {
                status: orderStatus,
                actor: "customer",
                changedBy: req.user._id,
                note: "Order placed by customer",
              },
            ],
          },
        ],
        { session },
      );

      createdOrder = order;

      
      // 9. Create Payment record
      if (paymentMethod === "COD") {
        await Payment.create(
          [
            {
              order: order._id,
              user: req.user._id,
              paymentMethod: "COD",
              gateway: null,
              amount: order.totalPrice,
              currency: "BDT",
              status: "pending",
            },
          ],
          { session },
        );
      } else if (paymentMethod === "ONLINE") {
        await Payment.create(
          [
            {
              order: order._id,
              user: req.user._id,
              paymentMethod: "ONLINE",
              gateway: "shurjopay",
              amount: order.totalPrice,
              currency: "BDT",
              status: "initiated",
              transactionId: order.orderNumber,
            },
          ],
          { session },
        );
      }


      // 10. Clear cart
      cart.items = [];
      await cart.save({ session });
    });

    // Transaction committed successfully
    return res.status(201).json({
      success: true,
      message: "Order placed successfully",
      data: {
        orderId: createdOrder._id,
        orderNumber: createdOrder.orderNumber,
        orderStatus: createdOrder.orderStatus,
        paymentMethod: createdOrder.paymentMethod,
        paymentStatus: createdOrder.paymentStatus,
        totalPrice: createdOrder.totalPrice,
        currency: createdOrder.currency,
      },
    });
  } catch (error) {
    console.error("Place Order Error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : "Failed to place order",
    });
  } finally {
    await session.endSession();
  }
};

// GET /api/orders/my-orders
const getMyOrders = async (req, res) => {
  try {
    // 1. Pagination
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 10),
    );

    const skip = (page - 1) * limit;

    // 2. Get customer's orders
    const [orders, totalOrders] = await Promise.all([
      Order.find({
        user: req.user._id,
      })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select(
          "orderNumber orderItems paymentMethod paymentStatus orderStatus totalPrice currency createdAt deliveredAt",
        )
        .lean(),

      Order.countDocuments({
        user: req.user._id,
      }),
    ]);

    // 3. Response
    return res.status(200).json({
      success: true,
      message: "Your orders fetched successfully",

      data: {
        orders,

        pagination: {
          currentPage: page,
          limit,
          totalOrders,
          totalPages: Math.ceil(totalOrders / limit),
          hasNextPage: page * limit < totalOrders,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (error) {
    console.error("Get My Orders Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch your orders",
    });
  }
};

// GET /api/orders/:id
const getSingleOrder = async (req, res) => {
  try {
    const { id } = req.params;

    // Validate MongoDB ObjectId
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    // Customer can only access their own order
    const order = await Order.findOne({
      _id: id,
      user: req.user._id,
    }).lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order details fetched successfully",
      data: {
        order,
      },
    });
  } catch (error) {
    console.error("Get Single Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch order details",
    });
  }
};

const cancelMyOrder = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { id } = req.params;
    const reason = req.body.reason?.trim() || "Cancelled by customer";

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    if (reason.length > 300) {
      return res.status(400).json({
        success: false,
        message: "Cancellation reason cannot exceed 300 characters",
      });
    }

    let cancelledOrder;

    await session.withTransaction(async () => {
      const order = await Order.findOne({
        _id: id,
        user: req.user._id,
      }).session(session);

      if (!order) {
        const error = new Error("Order not found");
        error.statusCode = 404;
        throw error;
      }

      // Only placed or pending-payment orders can be cancelled
      if (!["placed", "pending_payment"].includes(order.orderStatus)) {
        const error = new Error("This order can no longer be cancelled");
        error.statusCode = 400;
        throw error;
      }

      // Do not allow cancellation after payment
      if (order.paymentStatus !== "pending") {
        const error = new Error(
          "This order cannot be cancelled because its payment is not pending",
        );
        error.statusCode = 400;
        throw error;
      }

      // Restore stock only if it was previously reserved
      if (order.reservationStatus === "reserved") {
        const stockOperations = order.orderItems.map((item) => ({
          updateOne: {
            filter: { _id: item.product },
            update: {
              $inc: { stock: item.quantity },
            },
          },
        }));

        await Product.bulkWrite(stockOperations, { session });
      }

      order.orderStatus = "cancelled";
      order.reservationStatus = "released";
      order.cancelledAt = new Date();
      order.cancellationReason = reason;

      order.statusHistory.push({
        status: "cancelled",
        actor: "customer",
        changedBy: req.user._id,
        note: reason,
        changedAt: new Date(),
      });

      await order.save({ session });

      cancelledOrder = order;
    });

    return res.status(200).json({
      success: true,
      message: "Order cancelled successfully",
      data: {
        order: {
          _id: cancelledOrder._id,
          orderNumber: cancelledOrder.orderNumber,
          orderStatus: cancelledOrder.orderStatus,
          reservationStatus: cancelledOrder.reservationStatus,
          cancelledAt: cancelledOrder.cancelledAt,
        },
      },
    });
  } catch (error) {
    console.error("Cancel Order Error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to cancel order",
    });
  } finally {
    await session.endSession();
  }
};

const getOrderTracking = async (req, res) => {
  try {
    const { id } = req.params;

    // Validate Order ID
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    // Find only the logged-in customer's order
    const order = await Order.findOne({
      _id: id,
      user: req.user._id,
    })
      .select(
        "orderNumber orderStatus paymentStatus paymentMethod createdAt deliveredAt cancelledAt cancellationReason statusHistory",
      )
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Sort history from oldest to newest
    const trackingHistory = [...(order.statusHistory || [])].sort(
      (a, b) => new Date(a.changedAt) - new Date(b.changedAt),
    );

    return res.status(200).json({
      success: true,
      message: "Order tracking fetched successfully",
      data: {
        orderNumber: order.orderNumber,
        currentStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        orderPlacedAt: order.createdAt,
        deliveredAt: order.deliveredAt,
        cancelledAt: order.cancelledAt,
        cancellationReason: order.cancellationReason,
        trackingHistory,
      },
    });
  } catch (error) {
    console.error("Get Order Tracking Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch order tracking",
    });
  }
};

// Admin get all api

const getAllOrders = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 10),
    );

    const skip = (page - 1) * limit;

    // Optional filters
    const filter = {};

    if (req.query.status) {
      filter.orderStatus = req.query.status;
    }

    if (req.query.paymentStatus) {
      filter.paymentStatus = req.query.paymentStatus;
    }

    if (req.query.paymentMethod) {
      filter.paymentMethod = req.query.paymentMethod;
    }

    const [orders, totalOrders] = await Promise.all([
      Order.find(filter)
        .populate("user", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select(
          "orderNumber user orderStatus paymentStatus paymentMethod totalPrice currency createdAt",
        )
        .lean(),

      Order.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "All orders fetched successfully",
      data: {
        orders,
        pagination: {
          currentPage: page,
          limit,
          totalOrders,
          totalPages: Math.ceil(totalOrders / limit),
          hasNextPage: page * limit < totalOrders,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (error) {
    console.error("Get All Orders Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch orders",
    });
  }
};

const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const allowedTransitions = {
      placed: ["confirmed"],
      confirmed: ["processing"],
      processing: ["shipped"],
      shipped: ["delivered"],
    };

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const allowedNextStatuses = allowedTransitions[order.orderStatus] || [];

    if (!allowedNextStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change order status from ${order.orderStatus} to ${status}`,
      });
    }

    const updateFields = {
      orderStatus: status,
    };

    if (status === "delivered") {
      updateFields.deliveredAt = new Date();
    }

    const updatedOrder = await Order.findOneAndUpdate(
      {
        _id: id,
        orderStatus: order.orderStatus,
      },
      {
        $set: updateFields,
        $push: {
          statusHistory: {
            status,
            actor: "admin",
            changedBy: req.user._id,
            note: note?.trim() || `Order status changed to ${status}`,
            changedAt: new Date(),
          },
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!updatedOrder) {
      return res.status(409).json({
        success: false,
        message:
          "Order status was changed by another request. Please refresh and try again.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order status updated successfully",
      data: {
        order: updatedOrder,
      },
    });
  } catch (error) {
    console.error("Update Order Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update order status",
    });
  }
};

module.exports = {
  placeOrder,
  getMyOrders,
  getSingleOrder,
  cancelMyOrder,
  getOrderTracking,
  getAllOrders,
  updateOrderStatus,
};
