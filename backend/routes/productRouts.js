const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const admin = require("../middleware/adminMiddleware");
const upload = require("../middleware/uploadMiddleware");
const {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
} = require("../controllers/productControllers");

router
  .route("/")
  .post(authMiddleware, admin, upload.array("image", 5), createProduct)
  .get(getAllProducts);

router
  .route("/:id")
  .get(getProductById)
  .patch(authMiddleware, admin, updateProduct)
  .delete(authMiddleware, admin, deleteProduct);

module.exports = router;
