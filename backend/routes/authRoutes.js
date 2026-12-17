const {registerLimiter, loginLimiter, forgotPasswordLimiter, resetPasswordLimiter}  = require("../middleware/rateLimiter.js");
const protected = require("../middleware/authMiddleware.js");

const express = require("express");
const router = express.Router();
const {registerUser, loginUser, logOutUser, verifyEmail, resendOtp, forgotPassword, resetPassword} = require("../controllers/authControllers.js");


router.post('/register',registerLimiter, registerUser);
router.post("/verify-email", verifyEmail);
router.post("/resend-otp", resendOtp);
router.post("/login", loginLimiter ,loginUser);
router.post("/forgot-password",forgotPasswordLimiter ,forgotPassword);
router.post("/reset-password",resetPasswordLimiter, resetPassword);
router.post("/logout", logOutUser);

// router.get('/useres', protected , admin , getUsers);

router.get("/profile", protected, (req, res) => {
  res.status(200).json({
    success: true,
    message: "Authentication successful",
    user: req.user,
  });
});


module.exports= router;