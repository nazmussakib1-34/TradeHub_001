const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    // Related Order
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Payment Method
    paymentMethod: {
      type: String,
      enum: ["COD", "ONLINE"],
      required: true,
    },

    // Payment Gateway
    gateway: {
      type: String,
      default: null,
      trim: true,
    },

    // Amount in BDT paisa
    amount: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Amount must be a valid integer",
      },
    },

    currency: {
      type: String,
      default: "BDT",
      uppercase: true,
    },

    // Payment Status
    status: {
      type: String,
      enum: [
        "initiated",
        "pending",
        "successful",
        "failed",
        "cancelled",
        "partially_refunded",
        "refunded",
      ],
      default: "initiated",
    },

    // Gateway Transaction Information
    transactionId: {
      type: String,
      default: undefined,
      trim: true,
    },

    gatewayReference: {
      type: String,
      default: null,
      trim: true,
    },

    // Payment Timestamps
    initiatedAt: {
      type: Date,
      default: Date.now,
    },

    verifiedAt: {
      type: Date,
      default: null,
    },

    paidAt: {
      type: Date,
      default: null,
    },

    // Failure Information
    failureReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  },
);

// Indexes
paymentSchema.index({ order: 1, createdAt: -1 });

paymentSchema.index(
  { gateway: 1, transactionId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      transactionId: { $type: "string" },
    },
  },
);

// Model
const Payment =
  mongoose.models.Payment || mongoose.model("Payment", paymentSchema);

module.exports = Payment;
