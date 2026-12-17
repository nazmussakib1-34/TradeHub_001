const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema(
  {
    // 1. Customer who submitted the review
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User is required"],
    },

    // 2. Product being reviewed
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: [true, "Product is required"],
    },

    // 3. Order used to verify the purchase
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: [true, "Order is required"],
    },

    // 4. Star rating
    rating: {
      type: Number,
      required: [true, "Rating is required"],
      min: [1, "Rating must be at least 1"],
      max: [5, "Rating cannot exceed 5"],
      validate: {
        validator: Number.isInteger,
        message: "Rating must be an integer",
      },
    },

    // 5. Customer's review comment
    comment: {
      type: String,
      required: [true, "Review comment is required"],
      trim: true,
      minlength: [3, "Review must be at least 3 characters"],
      maxlength: [1000, "Review cannot exceed 1000 characters"],
    },

    // 6. Admin moderation
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
  },
  {
    timestamps: true,
  },
);

// One customer can review a product only once
reviewSchema.index({ user: 1, product: 1 }, { unique: true });

// Product review listing
reviewSchema.index({ product: 1, status: 1, createdAt: -1 });

// User's review history
reviewSchema.index({ user: 1, createdAt: -1 });

const Review = mongoose.model("Review", reviewSchema);

module.exports = Review;
