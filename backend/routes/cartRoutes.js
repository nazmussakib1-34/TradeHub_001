const express = require("express");
const router = express.Router();

const { addToCart, getMyCart, clearCart, updateCartItem, removeCartItem } = require("../controllers/cartControllers");
const authMiddleware = require("../middleware/authMiddleware");

router.use(authMiddleware);

router.route("/")
  .post(addToCart)
  .get(getMyCart)
  .delete(clearCart);

router.route("/:productId")
  .patch(updateCartItem)
  .delete(removeCartItem);


  module.exports = router;