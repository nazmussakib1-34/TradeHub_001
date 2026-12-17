const express = require("express");
const router = express.Router();
const { getUsers} = require("../controllers/userController.js");

const admin = require("../middleware/adminMiddleware.js");
const protected = require("../middleware/authMiddleware.js")



router.get("/", protected, admin, getUsers);

module.exports = router;
