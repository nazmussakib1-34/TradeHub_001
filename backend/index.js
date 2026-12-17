const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const startStockReservationScheduler = require("./services/stockReservationScheduler");

dotenv.config();
connectDB();
startStockReservationScheduler();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res)=>{
    res.send("Ecommerce Website has beeen started to created ");
});


app.use('/api/auth',  require('./routes/authRoutes.js'));
app.use('/api/categories', require('./routes/categoryRoutes.js'));
app.use('/api/products', require("./routes/productRouts.js"))
app.use('/api/users', require('./routes/usersRoutes.js'));
app.use("/api/cart", require("./routes/cartRoutes.js"));
app.use("/api/orders", require("./routes/orderRoutes.js"));
app.use("/api/payments", require("./routes/paymentRoutes.js"));
app.use("/api/reviews", require("./routes/reviewRoutes.js"))

const PORT = process.env.PORT || 5000;


app.listen(PORT, ()=>{
    console.log(`Server is Running in port ${PORT}`);
});