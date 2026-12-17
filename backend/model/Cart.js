const mongoose = require("mongoose");

// 1. Cart Item Schema
const cartItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },

    quantity: {
      type: Number,
      required: true,
      min: [1, "Quantity must be at least 1"],
      default: 1,
    },

    price: {
      type: Number,
      required: true,
      min: [0, "Price cannot be negative"],
    },
  },
  { _id: false },
);

// 2. Cart Schema
const cartSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    items: {
      type: [cartItemSchema],
      default: [],

      validate: {
        validator: function (items) {
          return items.length <= 100;
        },
        message: "A cart cannot contain more than 100 unique products.",
      },
    },
  },
  {
    timestamps: true,
  },
);

// 3. Export Model
module.exports = mongoose.model("Cart", cartSchema);
