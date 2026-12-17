const mongoose = require("mongoose");

const Review = require("../../model/review");
const Product = require("../../model/Product");
const Order = require("../../model/Order");

// Create Review
const createReview = async (req, res) => {
  try {
    const { productId, rating, comment } = req.body;

    // 1. Validate product ID
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    // 2. Validate rating
    if (
      rating === undefined ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be an integer between 1 and 5",
      });
    }

    // 3. Validate comment
    if (
      typeof comment !== "string" ||
      comment.trim().length < 3 ||
      comment.trim().length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Review comment must be between 3 and 1000 characters",
      });
    }

    // 4. Check if product exists
    const product = await Product.findById(productId);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    // 5. Verify customer's delivered order
    const deliveredOrder = await Order.findOne({
      user: req.user._id,
      orderStatus: "delivered",
      "orderItems.product": productId,
    });

    if (!deliveredOrder) {
      return res.status(403).json({
        success: false,
        message: "You can only review products from your delivered orders",
      });
    }

    // 6. Check existing review
    const existingReview = await Review.findOne({
      user: req.user._id,
      product: productId,
    });

    if (existingReview) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this product",
      });
    }

    // 7. Create review
    const review = await Review.create({
      user: req.user._id,
      product: productId,
      order: deliveredOrder._id,
      rating,
      comment: comment.trim(),
      status: "pending",
    });

    return res.status(201).json({
      success: true,
      message: "Review submitted successfully. Waiting for admin approval.",
      data: {
        review,
      },
    });
  } catch (error) {
    // Handle duplicate review race condition
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this product",
      });
    }

    console.error("Create Review Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const getProductReviews = async (req, res) => {
  try {
    const { productId } = req.params;

    // 1. Validate product ID
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    // 2. Check product existence
    const product = await Product.findById(productId).select("_id");

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    // 3. Pagination
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 10),
    );

    const skip = (page - 1) * limit;

    // 4. Find approved reviews
    const filter = {
      product: productId,
      status: "approved",
    };

    const [reviews, totalReviews] = await Promise.all([
      Review.find(filter)
        .populate("user", "name")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      Review.countDocuments(filter),
    ]);

    // 5. Pagination information
    const totalPages = Math.ceil(totalReviews / limit);

    return res.status(200).json({
      success: true,
      message: "Product reviews fetched successfully",
      data: {
        reviews,
        pagination: {
          currentPage: page,
          limit,
          totalReviews,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (error) {
    console.error("Get Product Reviews Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const updateReview = async (req, res) => {
  try {
    const { reviewId } = req.params;
    const { rating, comment } = req.body;

    // 1. Validate Review ID
    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review ID",
      });
    }

    // 2. Validate rating
    if (
      rating === undefined ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be an integer between 1 and 5",
      });
    }

    // 3. Validate comment
    if (
      typeof comment !== "string" ||
      comment.trim().length < 3 ||
      comment.trim().length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Review comment must be between 3 and 1000 characters",
      });
    }

    // 4. Find review belonging to the logged-in customer
    const review = await Review.findOne({
      _id: reviewId,
      user: req.user._id,
    });

    if (!review) {
      return res.status(404).json({
        success: false,
        message: "Review not found or you are not authorized to update it",
      });
    }

    // 5. Update review
    review.rating = rating;
    review.comment = comment.trim();

    // Edited review must be approved again
    review.status = "pending";

    await review.save();

    return res.status(200).json({
      success: true,
      message: "Review updated successfully. Waiting for admin approval.",
      data: { review },
    });
  } catch (error) {
    console.error("Update Review Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update review",
    });
  }
};

const deleteReview = async (req, res) => {
  try {
    const { reviewId } = req.params;

    // 1. Validate Review ID
    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review ID",
      });
    }

    // 2. Find review owned by logged-in customer
    const review = await Review.findOne({
      _id: reviewId,
      user: req.user._id,
    });

    if (!review) {
      return res.status(404).json({
        success: false,
        message: "Review not found or you are not authorized to delete it",
      });
    }

    const productId = review.product;

    // 3. Delete review
    await review.deleteOne();

    // 4. Recalculate approved review statistics
    const result = await Review.aggregate([
      {
        $match: {
          product: productId,
          status: "approved",
        },
      },
      {
        $group: {
          _id: null,
          averageRating: { $avg: "$rating" },
          totalReviews: { $sum: 1 },
        },
      },
    ]);

    const ratings = result.length
      ? Math.round(result[0].averageRating * 10) / 10
      : 0;

    const numOfReviews = result.length ? result[0].totalReviews : 0;

    // 5. Update Product rating summary
    await Product.findByIdAndUpdate(productId, {
      ratings,
      numOfReviews,
    });

    return res.status(200).json({
      success: true,
      message: "Review deleted successfully",
      data: {
        reviewId,
        ratings,
        numOfReviews,
      },
    });
  } catch (error) {
    console.error("Delete Review Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete review",
    });
  }
};

const updateReviewStatus = async (req, res) => {
  try {
    const { reviewId } = req.params;
    const { status } = req.body;

    // 1. Validate Review ID
    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review ID",
      });
    }

    // 2. Validate approval status
    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected",
      });
    }
    // 3. Find and update review
    const review = await Review.findByIdAndUpdate(
      reviewId,
      { status },
      { new: true, runValidators: true },
    );

    if (!review) {
      return res.status(404).json({
        success: false,
        message: "Review not found",
      });
    }

    // 4. Recalculate approved review statistics
    const result = await Review.aggregate([
      {
        $match: {
          product: review.product,
          status: "approved",
        },
      },
      {
        $group: {
          _id: null,
          averageRating: { $avg: "$rating" },
          totalReviews: { $sum: 1 },
        },
      },
    ]);

    const ratings = result.length
      ? Math.round(result[0].averageRating * 10) / 10
      : 0;

    const numOfReviews = result.length ? result[0].totalReviews : 0;

    // 5. Update Product rating summary
    await Product.findByIdAndUpdate(review.product, {
      ratings,
      numOfReviews,
    });

    return res.status(200).json({
      success: true,
      message:
        status === "approved"
          ? "Review approved successfully"
          : "Review rejected successfully",
      data: {
        review,
        productRating: {
          ratings,
          numOfReviews,
        },
      },
    });
  } catch (error) {
    console.error("Update Review Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update review status",
    });
  }
};




const getAdminReviews = async (req, res) => {
  try {
    // 1. Pagination
    const page = Number(req.query.page ?? 1);
    const requestedLimit = Number(req.query.limit ?? 10);

    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(requestedLimit) ||
      requestedLimit < 1
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
      });
    }

    const limit = Math.min(requestedLimit, 50);
    const skip = (page - 1) * limit;

    // 2. Query parameters
    const { status, product, rating, search, sort } = req.query;

    // 3. Status validation
    const allowedStatuses = ["pending", "approved", "rejected"];

    if (status !== undefined && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review status",
      });
    }

    // 4. Product ID validation
    if (
      product !== undefined &&
      (typeof product !== "string" ||
        !mongoose.Types.ObjectId.isValid(product))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    // 5. Rating validation
    if (
      rating !== undefined &&
      (typeof rating !== "string" || !/^[1-5]$/.test(rating))
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be between 1 and 5",
      });
    }

    // 6. Search validation
    let searchTerm;

    if (search !== undefined) {
      if (typeof search !== "string") {
        return res.status(400).json({
          success: false,
          message: "Invalid search value",
        });
      }

      searchTerm = search.trim();

      if (searchTerm.length < 2 || searchTerm.length > 100) {
        return res.status(400).json({
          success: false,
          message: "Search must be between 2 and 100 characters",
        });
      }
    }

    // 7. Sorting validation
    const allowedSorts = ["newest", "oldest"];

    const sortOption = sort ?? "newest";

    if (!allowedSorts.includes(sortOption)) {
      return res.status(400).json({
        success: false,
        message: "Sort must be newest or oldest",
      });
    }

    // 8. Build filter
    const filter = {};

    if (status) {
      filter.status = status;
    }

    if (product) {
      filter.product = product;
    }

    if (rating !== undefined) {
      filter.rating = Number(rating);
    }

    // 9. Search by customer name or product name
    if (searchTerm) {
      // Escape special regex characters
      const escapedSearch = searchTerm.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      const searchRegex = new RegExp(escapedSearch, "i");

      const [users, products] = await Promise.all([
        User.find({ name: searchRegex })
          .select("_id")
          .lean(),

        Product.find({ name: searchRegex })
          .select("_id")
          .lean(),
      ]);

      const userIds = users.map((user) => user._id);
      const productIds = products.map((item) => item._id);

      filter.$or = [
        { user: { $in: userIds } },
        { product: { $in: productIds } },
      ];
    }

    // 10. Sorting
    const sortQuery =
      sortOption === "oldest"
        ? { createdAt: 1, _id: 1 }
        : { createdAt: -1, _id: -1 };

    // 11. Fetch reviews and total count
    const [reviews, totalReviews] = await Promise.all([
      Review.find(filter)
        .select(
          "user product order rating comment status createdAt updatedAt"
        )
        .populate("user", "name")
        .populate("product", "name")
        .sort(sortQuery)
        .skip(skip)
        .limit(limit)
        .lean(),

      Review.countDocuments(filter),
    ]);

    // 12. Pagination information
    const totalPages = Math.ceil(totalReviews / limit);

    // 13. Response
    return res.status(200).json({
      success: true,
      message: "Admin reviews fetched successfully",

      data: {
        reviews,

        pagination: {
          currentPage: page,
          limit,
          totalReviews,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1 && page <= totalPages,
        },
      },
    });
  } catch (error) {
    console.error("Get Admin Reviews Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch admin reviews",
    });
  }
};


module.exports = {
  createReview,
  getProductReviews,
  updateReview,
  deleteReview,
  updateReviewStatus,
  getAdminReviews
};
