const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const {
  createReview,
  getProductReviews,
  updateReview,
  deleteReview,
  updateReviewStatus,
  getAdminReviews,
} = require("../controllers/Review/reviewControllers");

router.route("/product/:productId").get(getProductReviews);
// Customer must be authenticated
router.route("/").post(authMiddleware, createReview);

router
  .route("/:reviewId")
  .patch(authMiddleware, updateReview)
  .delete(authMiddleware, deleteReview);

router
  .route("/admin/:reviewId/status")
  .patch(authMiddleware, adminMiddleware, updateReviewStatus);

router.route("/admin").get(authMiddleware, adminMiddleware, getAdminReviews);
module.exports = router;
