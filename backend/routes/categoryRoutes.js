const express = require("express");
const router = express.Router();
const {
  createCategory,
  getAllCategories,
  getAllCategoriesForAdmin,
  updateCategoryStatus,
  getCategoryById,
  updateCategory,
  deleteCategory,
} = require("../controllers/categoryControllers");

// Middlewares
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

// Create category (Admin only)
router
  .route("/")
  .get(getAllCategories)
  .post(authMiddleware, adminMiddleware, createCategory);

router
  .route("/admin")
  .get(authMiddleware, adminMiddleware, getAllCategoriesForAdmin);

router
  .route("/:id/status")
  .patch(authMiddleware, adminMiddleware, updateCategoryStatus);

router
  .route("/:id")
  .get(getCategoryById)
  .patch(authMiddleware, adminMiddleware, updateCategory)
  .delete(authMiddleware, adminMiddleware, deleteCategory);

module.exports = router;