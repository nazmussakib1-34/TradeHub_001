const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const admin = require("../middleware/adminMiddleware");
const { checkout } = require("../controllers/Order/cheackOutControllers");
const {
  placeOrder,
  getMyOrders,
  getSingleOrder,
  cancelMyOrder,
  getOrderTracking,
  getAllOrders,
  updateOrderStatus,
} = require("../controllers/Order/orderController");

router.use(authMiddleware);

// Customer route
router.post("/checkout", checkout);
router.post("/place", placeOrder);
router.get("/my-orders", getMyOrders);

// Admin Route

router.get("/admin/all", admin, getAllOrders);
router.patch("/admin/:id/status", admin, updateOrderStatus);


// customer Dynamic Route
router.get("/:id", getSingleOrder);
router.patch("/:id/cancel", cancelMyOrder);
router.get("/:id/tracking", getOrderTracking);

module.exports = router;
