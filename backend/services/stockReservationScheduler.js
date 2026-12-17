const cron = require("node-cron");
const mongoose = require("mongoose");

const Order = require("../model/Order");
const Product = require("../model/Product");

const releaseExpiredReservations = async () => {
    console.log("Server of Reservation is connected to index.js file");
  try {
    const expiredOrders = await Order.find({
      reservationStatus: "reserved",
      reservationExpiresAt: { $lte: new Date() },
    }).select("_id");

    for (const orderItem of expiredOrders) {
      const session = await mongoose.startSession();

      try {
        await session.withTransaction(async () => {
          // 1. Atomically claim the expired reservation
          const order = await Order.findOneAndUpdate(
            {
              _id: orderItem._id,
              reservationStatus: "reserved",
              reservationExpiresAt: { $lte: new Date() },
            },
            {
              $set: { reservationStatus: "released" },
            },
            {
              new: true,
              session,
            },
          );

          // Already released or payment committed
          if (!order) return;

          // 2. Return reserved quantities to product stock
          for (const item of order.orderItems) {
            const result = await Product.updateOne(
              { _id: item.product },
              {
                $inc: { stock: item.quantity },
              },
              { session },
            );

            if (result.matchedCount !== 1) {
              throw new Error(`Product not found: ${item.product}`);
            }
          }

          console.log(`Stock released for order: ${order.orderNumber}`);
        });
      } catch (error) {
        console.error(
          `Reservation release failed for ${orderItem._id}:`,
          error.message,
        );
      } finally {
        await session.endSession();
      }
    }
  } catch (error) {
    console.error("Reservation scheduler error:", error);
  }
};

// Run every minute
const startStockReservationScheduler = () => {
  cron.schedule("* * * * *", () => {
    releaseExpiredReservations();
  });

  console.log("Stock reservation scheduler started");
};

module.exports = startStockReservationScheduler;
