const mongoose = require("mongoose");

// 1. Order Item Schema
const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    sku: {
      type: String,
      default: null,
      trim: true,
    },

    image: {
      type: String,
      required: true,
    },

    // Price per unit in BDT paisa
    price: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Price must be a valid integer",
      },
    },

    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "Quantity must be an integer",
      },
    },

    // price * quantity
    lineTotal: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Line total must be a valid integer",
      },
    },
  },
  { _id: false },
);

// 2. Shipping Address Schema
const shippingAddressSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      trim: true,
    },

    address: {
      type: String,
      required: true,
      trim: true,
    },

    city: {
      type: String,
      required: true,
      trim: true,
    },

    district: {
      type: String,
      required: true,
      trim: true,
    },

    postalCode: {
      type: String,
      default: null,
      trim: true,
    },

    country: {
      type: String,
      required: true,
      default: "Bangladesh",
    },

    deliveryNote: {
      type: String,
      default: null,
      trim: true,
    },
  },
  { _id: false },
);

// 3. Order Status History
const statusHistorySchema = new mongoose.Schema({
  status: {
    type: String,
    required: true,
  },

  actor: {
    type: String,
    enum: ["customer", "admin", "system"],
    required: true,
  },

  changedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },

  note: {
    type: String,
    default: null,
    trim: true,
  },

  changedAt: {
    type: Date,
    default: Date.now,
  },
});

// 4. Main Order Schema
const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    orderItems: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: "Order must contain at least one item",
      },
    },

    shippingAddress: {
      type: shippingAddressSchema,
      required: true,
    },

    // Payment Details
    paymentMethod: {
      type: String,
      enum: ["COD", "ONLINE"],
      required: true,
    },

    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "partially_refunded", "refunded"],
      default: "pending",
    },

    paidAt: {
      type: Date,
      default: null,
    },

    totalRefunded: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Refund amount must be a valid integer",
      },
    },

    // Order Status
    orderStatus: {
      type: String,
      enum: [
        "pending_payment",
        "placed",
        "confirmed",
        "processing",
        "shipped",
        "delivered",
        "cancelled",
        "return_requested",
        "returned",
      ],
      default: "placed",
    },

    // Price Details (BDT paisa)
    itemsPrice: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },

    shippingPrice: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },

    taxPrice: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },

    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },

    totalPrice: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },

    currency: {
      type: String,
      default: "BDT",
      uppercase: true,
    },

    // Delivery
    deliveredAt: {
      type: Date,
      default: null,
    },

    // Cancellation
    cancelledAt: {
      type: Date,
      default: null,
    },

    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    // Payment Initiation Lock
    paymentInitiationLock: {
      token: {
        type: String,
        default: null,
      },

      expiresAt: {
        type: Date,
        default: null,
      },
    },

    // Stock Reservation
    reservationStatus: {
      type: String,
      enum: ["none", "reserved", "committed", "released"],
      default: "none",
    },

    reservedAt: {
      type: Date,
      default: null,
    },

    reservationExpiresAt: {
      type: Date,
      default: null,
    },

    // Audit Trail
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

// 5. Indexes
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1 });

orderSchema.index({
  reservationStatus: 1,
  reservationExpiresAt: 1,
});

// 6. Model
const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);

module.exports = Order;
