const User = require('../model/User.js');
const bcrypt = require("bcrypt");
const crypto =require("crypto");
const sendEmail = require("../utils/sendEmail.js");
const jwt = require("jsonwebtoken");


// register Functionality

const registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // 1. Validate required fields
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedName || !normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    // 2. Validate name and email
    if (normalizedName.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Name cannot exceed 50 characters",
      });
    }

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    // 3. Validate password
    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters",
      });
    }

    // bcrypt supports a maximum of 72 bytes
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Password is too long",
      });
    }

    // 4. Check existing account
    const existingUser = await User.findOne({
      email: normalizedEmail,
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: existingUser.isVerified
          ? "Email already registered"
          : "An unverified account already exists. Please request a new OTP.",
      });
    }

    // 5. Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // 6. Generate secure OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const hashedOtp = await bcrypt.hash(otp, 10);

    const otpExpires = new Date(Date.now() + 5 * 60 * 1000);

    // 7. Create user
    const user = await User.create({
      name: normalizedName,
      email: normalizedEmail,
      password: hashedPassword,
      role: "customer",
      isVerified: false,
      otp: hashedOtp,
      otpExpires,
      otpAttempts: 0,
    });

    // 8. Send verification email
    // Escape user input before inserting it into HTML
    const safeName = normalizedName.replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char]
    );

    const emailHtml = `
      <h2>Welcome to E-Products, ${safeName}!</h2>
      <p>Thank you for registering.</p>
      <p>Your email verification OTP is:</p>
      <h1>${otp}</h1>
      <p>This OTP expires in 5 minutes.</p>
      <p>If you did not create this account, please ignore this email.</p>
    `;

    try {
      await sendEmail(
        normalizedEmail,
        "E-Products - Email Verification",
        emailHtml
      );
    } catch (emailError) {
      console.error("Registration email error:", emailError);

      // User remains unverified.
      // They can request another OTP through the resend endpoint.
      return res.status(503).json({
        success: false,
        message:
          "Account created, but verification email could not be sent. Please request a new OTP.",
      });
    }

    // 9. Send response
    return res.status(201).json({
      success: true,
      message: "Registration successful. Please verify your email.",
      data: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);

    // Handle duplicate email race condition
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};


// verify email functionality

const verifyEmail = async (req, res) => {
  try {
    const { email, otp } = req.body;

    // 1. Validate input
    if (
      typeof email !== "string" ||
      typeof otp !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and OTP are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: "OTP must be exactly 6 digits",
      });
    }

    // 2. Find user and include hidden OTP fields
    const user = await User.findOne({
      email: normalizedEmail,
    }).select("+otp +otpExpires +otpAttempts");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // 3. Check already verified
    if (user.isVerified) {
      return res.status(400).json({
        success: false,
        message: "Email is already verified",
      });
    }

    // 4. Check OTP availability
    if (!user.otp || !user.otpExpires) {
      return res.status(400).json({
        success: false,
        message: "OTP not found. Please request a new OTP.",
      });
    }

    // 5. Check OTP expiry
    const now = new Date();

    if (user.otpExpires <= now) {
      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    // 6. Check maximum attempts
    if ((user.otpAttempts || 0) >= 5) {
      return res.status(429).json({
        success: false,
        message: "Too many incorrect attempts. Please request a new OTP.",
      });
    }

    // 7. Compare submitted OTP with hashed OTP
    const isOtpValid = await bcrypt.compare(otp, user.otp);

    // 8. Handle incorrect OTP
    if (!isOtpValid) {
      const updatedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          isVerified: false,
          otp: user.otp,
          otpExpires: { $gt: new Date() },
          otpAttempts: { $lt: 5 },
        },
        {
          $inc: { otpAttempts: 1 },
        },
        { new: true }
      ).select("+otpAttempts");

      if (!updatedUser) {
        return res.status(429).json({
          success: false,
          message: "OTP is expired or maximum attempts reached. Please request a new OTP.",
        });
      }

      const remainingAttempts = 5 - updatedUser.otpAttempts;

      return res.status(400).json({
        success: false,
        message: "Invalid OTP",
        remainingAttempts,
      });
    }

    // 9. Verify email atomically and clear OTP
    const verifiedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        isVerified: false,
        otp: user.otp,
        otpExpires: { $gt: new Date() },
        otpAttempts: { $lt: 5 },
      },
      {
        $set: { isVerified: true },
        $unset: {
          otp: 1,
          otpExpires: 1,
          otpAttempts: 1,
        },
      },
      { new: true }
    );

    if (!verifiedUser) {
      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired. Please request a new OTP.",
      });
    }

    // 10. Success response
    return res.status(200).json({
      success: true,
      message: "Email verified successfully. You can now login.",
      data: {
        id: verifiedUser._id,
        name: verifiedUser.name,
        email: verifiedUser.email,
        role: verifiedUser.role,
        isVerified: verifiedUser.isVerified,
      },
    });

  } catch (error) {
    console.error("Email verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};



// resend opt functionality


const resendOtp = async (req, res) => {
  try {
    const { email } = req.body || {};

    // 1. Validate email
    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    // 2. Find user
    const user = await User.findOne({
      email: normalizedEmail,
    }).select("+otp +otpExpires +otpAttempts");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // 3. Check verification status
    if (user.isVerified) {
      return res.status(400).json({
        success: false,
        message: "Email is already verified",
      });
    }

    // 4. Generate new OTP
    const otp = crypto.randomInt(100000, 1000000).toString();

    // 5. Hash OTP
    const hashedOtp = await bcrypt.hash(otp, 10);

    // 6. Set expiry
    const otpExpires = new Date(Date.now() + 5 * 60 * 1000);

    // 7. Update database
    user.otp = hashedOtp;
    user.otpExpires = otpExpires;
    user.otpAttempts = 0;

    await user.save();

    // 8. Send verification email
    const emailHtml = `
      <h2>E-Products Email Verification</h2>
      <p>Your new verification OTP is:</p>
      <h1>${otp}</h1>
      <p>This OTP will expire in 5 minutes.</p>
    `;

    try {
      await sendEmail(
        normalizedEmail,
        "E-Products - New Verification OTP",
        emailHtml
      );
    } catch (emailError) {
      console.error("Resend OTP email error:", emailError);

      return res.status(503).json({
        success: false,
        message: "Could not send verification email. Please try again later.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "New verification OTP sent successfully",
    });

  } catch (error) {
    console.error("Resend OTP error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};





// Login  Functionality 




const loginUser = async (req, res) => {
  try {
    // Step 1: Get request body
    const { email, password } = req.body || {};

    // Step 2: Required field validation
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    // Step 3: Normalize email
    const normalizedEmail = email.trim().toLowerCase();

    // Step 4: Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    // Step 5: Password length validation
    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Step 6: Find user
    const user = await User.findOne({
      email: normalizedEmail,
    }).select("+password");

    // Step 7: Check user
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Step 8: Check email verification
    if (!user.isVerified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email before login",
      });
    }

    // Step 9: Compare password
    const isPasswordCorrect = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Step 10: Generate JWT
    const token = jwt.sign(
      { id: user._id ,
         tokenVersion: user.tokenVersion,
      },

      process.env.JWT_SECRET,
      { expiresIn: "10d" }
    );

    // Step 11: Send response
    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      data: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isVerified: user.isVerified,
      },
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const escapeHtml = (value = "") => {
  return value.replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });
};




const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body || {};

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    const user = await User.findOne({
      email: normalizedEmail,
      isVerified: true,
    });

    if (!user) {
      return res.status(200).json({
        success: true,
        message:
          "If an account exists with this email, a password reset OTP will be sent.",
      });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();

    const hashedOtp = await bcrypt.hash(otp, 10);

    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

    user.resetPasswordOtp = hashedOtp;
    user.resetPasswordOtpExpires = otpExpires;
    user.resetPasswordOtpAttempts = 0;

    await user.save();

    const safeName = escapeHtml(user.name);

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; padding: 20px;">
        <h2>E-Products Password Reset</h2>
        <p>Hello ${safeName},</p>
        <p>Your password reset OTP is:</p>
        <h1>${otp}</h1>
        <p>This OTP will expire in 10 minutes.</p>
        <p>If you did not request this, please ignore this email.</p>
      </div>
    `;

    try {
      await sendEmail(
        normalizedEmail,
        "E-Products - Password Reset OTP",
        emailHtml
      );
    } catch (emailError) {
      console.error("Forgot password email error:", emailError);

      await User.updateOne(
        {
          _id: user._id,
          resetPasswordOtp: hashedOtp,
        },
        {
          $unset: {
            resetPasswordOtp: 1,
            resetPasswordOtpExpires: 1,
            resetPasswordOtpAttempts: 1,
          },
        }
      );
    }

    return res.status(200).json({
      success: true,
      message:
        "If an account exists with this email, a password reset OTP will be sent.",
    });

  } catch (error) {
    console.error("Forgot password error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};



const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body || {};

    // 1. Email validation
    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    // 2. OTP validation
    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid 6-digit OTP",
      });
    }

    // 3. New password validation
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters",
      });
    }

    if (Buffer.byteLength(newPassword, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Password is too long",
      });
    }

    // 4. Find verified user and select hidden OTP fields
    const user = await User.findOne({
      email: normalizedEmail,
      isVerified: true,
    }).select(
      "+resetPasswordOtp +resetPasswordOtpExpires +resetPasswordOtpAttempts"
    );

    if (!user || !user.resetPasswordOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired OTP",
      });
    }

    // 5. Check OTP expiry
    if (
      !user.resetPasswordOtpExpires ||
      user.resetPasswordOtpExpires.getTime() <= Date.now()
    ) {
      await User.updateOne(
        {
          _id: user._id,
          resetPasswordOtp: user.resetPasswordOtp,
        },
        {
          $unset: {
            resetPasswordOtp: 1,
            resetPasswordOtpExpires: 1,
            resetPasswordOtpAttempts: 1,
          },
        }
      );

      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    // 6. Check maximum OTP attempts
    const MAX_ATTEMPTS = 5;

    if (user.resetPasswordOtpAttempts >= MAX_ATTEMPTS) {
      await User.updateOne(
        {
          _id: user._id,
          resetPasswordOtp: user.resetPasswordOtp,
        },
        {
          $unset: {
            resetPasswordOtp: 1,
            resetPasswordOtpExpires: 1,
            resetPasswordOtpAttempts: 1,
          },
        }
      );

      return res.status(429).json({
        success: false,
        message: "Too many OTP attempts. Please request a new OTP.",
      });
    }

    // 7. Verify OTP
    const isOtpValid = await bcrypt.compare(
      otp,
      user.resetPasswordOtp
    );

    if (!isOtpValid) {
      const updatedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          resetPasswordOtp: user.resetPasswordOtp,
          resetPasswordOtpExpires: { $gt: new Date() },
          resetPasswordOtpAttempts: { $lt: MAX_ATTEMPTS },
        },
        {
          $inc: {
            resetPasswordOtpAttempts: 1,
          },
        },
        {
          new: true,
        }
      );

      if (!updatedUser) {
        return res.status(400).json({
          success: false,
          message: "Invalid or expired OTP",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Incorrect OTP",
        remainingAttempts: Math.max(
          0,
          MAX_ATTEMPTS - updatedUser.resetPasswordOtpAttempts
        ),
      });
    }

    // 8. Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    // 9. Atomically update password and consume OTP
    const updatedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        resetPasswordOtp: user.resetPasswordOtp,
        resetPasswordOtpExpires: { $gt: new Date() },
        resetPasswordOtpAttempts: { $lt: MAX_ATTEMPTS },
      },
      {
        $set: {
          password: hashedPassword,
        },
        $inc: {
          tokenVersion: 1,
        },
        $unset: {
          resetPasswordOtp: 1,
          resetPasswordOtpExpires: 1,
          resetPasswordOtpAttempts: 1,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedUser) {
      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired. Please try again.",
      });
    }

    // 10. Success response
    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please login again.",
    });

  } catch (error) {
    console.error("Reset password error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};



const logOutUser = async (req, res) => {
  try {
    await User.findByIdAndUpdate(
      req.user._id,
      { $inc: { tokenVersion: 1 } }
    );

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });

  } catch (error) {
    console.error("Logout Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};



module.exports = { registerUser, verifyEmail, loginUser, resendOtp, forgotPassword, resetPassword, logOutUser};
