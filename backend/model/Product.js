const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    // 1. Basic Information
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
      minlength: 3,
      maxlength: 150,
    },

    slug: {
      type: String,
      required: [true, "Product slug is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },

    description: {
      type: String,
      required: [true, "Product description is required"],
      trim: true,
      maxlength: 5000,
    },

    // 2. Pricing
    price: {
      type: Number,
      required: [true, "Product price is required"],
      min: [0, "Price cannot be negative"],
    },

    originalPrice: {
      type: Number,
      min: [0, "Original price cannot be negative"],
      validate: {
        validator: function (value) {
          return value == null || value >= this.price;
        },
        message: "Original price must be greater than or equal to price",
      },
    },

    // 3. Product Identification
    sku: {
      type: String,
      required: [true, "Product SKU is required"],
      unique: true,
      uppercase: true,
      trim: true,
    },

    brand: {
      type: String,
      trim: true,
    },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: [true, "Product category is required"],
    },

    // 4. Product Images
    images: {
      type: [
        {
          url: {
            type: String,
            required: true,
          },
          publicId: {
            type: String,
            required: true,
          },
        },
      ],
      validate: {
        validator: function (images) {
          return images.length > 0;
        },
        message: "At least one product image is required",
      },
    },

    // 5. Inventory
    stock: {
      type: Number,
      required: true,
      default: 0,
      min: [0, "Stock cannot be negative"],
      validate: {
        validator: Number.isInteger,
        message: "Stock must be an integer",
      },
    },

    // 6. Ratings and Reviews Summary
    ratings: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },

    numOfReviews: {
      type: Number,
      default: 0,
      min: 0,
    },

    // 7. Product Status
    isActive: {
      type: Boolean,
      default: true,
    },

    isFeatured: {
      type: Boolean,
      default: false,
    },

    // 8. SEO Information
    metaTitle: {
      type: String,
      trim: true,
      maxlength: 70,
    },

    metaDescription: {
      type: String,
      trim: true,
      maxlength: 170,
    },
  },
  {
    timestamps: true,
  }
);

// 9. Database Indexes
productSchema.index({ category: 1, price: 1 });
productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ ratings: -1 });
productSchema.index({ price: 1, _id: 1 });

const Product = mongoose.model("Product", productSchema);

module.exports = Product;
