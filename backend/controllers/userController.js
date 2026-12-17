const User = require("../model/User.js");

const getUsers = async (req, res) => {
  try {
    const users = await User.find().select("-password -otp");

    return res.status(200).json({
      success: true,
      message: "Users fetched successfully",
      count: users.length,
      data: users,
    });
  } catch (error) {
    console.error("Get Users Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
};

module.exports = { getUsers };
