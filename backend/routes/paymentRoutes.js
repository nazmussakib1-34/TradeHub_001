const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const {
  collectCodPayment,
  initiateOnlinePayment,
  handleShurjoPayReturn,
  handleShurjoPayIPN,
} = require("../controllers/Payment/paymentController");



router.patch("/:paymentId/collect-cod",authMiddleware, adminMiddleware, collectCodPayment);

router.post("/initiate", authMiddleware, initiateOnlinePayment);

router.get("/shurjopay/return", handleShurjoPayReturn);
router.post("/shurjopay/return", handleShurjoPayReturn);
router.post("/shurjopay/ipn", handleShurjoPayIPN);
module.exports = router;
