const mongoose = require("mongoose");
const crypto = require("crypto");

const Payment = require("../../model/Payment");
const Order = require("../../model/Order");

const User = require("../../model/User");
const { getShurjoPayToken } = require("../../utils/surjoPay");

// Admin collects COD payment
const collectCodPayment = async (req, res) => {
  const { paymentId } = req.params;

  // Validate MongoDB ObjectId
  if (!mongoose.isValidObjectId(paymentId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment ID",
    });
  }

  const session = await mongoose.startSession();

  try {
    let collectedPayment;

    await session.withTransaction(async () => {
      // 1. Find payment
      const payment = await Payment.findById(paymentId).session(session);

      if (!payment) {
        const error = new Error("Payment not found");
        error.statusCode = 404;
        throw error;
      }

      // 2. Only COD payment can be collected here
      if (payment.paymentMethod !== "COD") {
        const error = new Error("This is not a COD payment");
        error.statusCode = 400;
        throw error;
      }

      // 3. Prevent duplicate collection
      if (payment.status !== "pending") {
        const error = new Error(
          `Payment cannot be collected. Current status: ${payment.status}`,
        );
        error.statusCode = 409;
        throw error;
      }

      // 4. Find related order
      const order = await Order.findById(payment.order).session(session);

      if (!order) {
        const error = new Error("Related order not found");
        error.statusCode = 404;
        throw error;
      }

      if (
        order.paymentMethod !== "COD" ||
        order.paymentStatus !== "pending" ||
        order.orderStatus === "cancelled"
      ) {
        const error = new Error(
          "Order is not eligible for COD payment collection",
        );
        error.statusCode = 409;
        throw error;
      }

      // 5. Update payment atomically
      const updatedPayment = await Payment.findOneAndUpdate(
        {
          _id: paymentId,
          paymentMethod: "COD",
          status: "pending",
        },
        {
          $set: {
            status: "successful",
            paidAt: new Date(),
            verifiedAt: new Date(),
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedPayment) {
        const error = new Error("Payment was already processed");
        error.statusCode = 409;
        throw error;
      }

      // 6. Update related order
      const updatedOrder = await Order.findOneAndUpdate(
        {
          _id: order._id,
          paymentStatus: "pending",
          paymentMethod: "COD",
        },
        {
          $set: {
            paymentStatus: "paid",
            paidAt: new Date(),
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!updatedOrder) {
        const error = new Error("Order payment status could not be updated");
        error.statusCode = 409;
        throw error;
      }

      collectedPayment = {
        payment: updatedPayment,
        order: updatedOrder,
      };
    });

    return res.status(200).json({
      success: true,
      message: "COD payment collected successfully",
      data: {
        paymentId: collectedPayment.payment._id,
        orderId: collectedPayment.order._id,
        orderNumber: collectedPayment.order.orderNumber,
        amount: collectedPayment.payment.amount,
        currency: collectedPayment.payment.currency,
        paymentStatus: collectedPayment.payment.status,
        orderPaymentStatus: collectedPayment.order.paymentStatus,
        paidAt: collectedPayment.payment.paidAt,
      },
    });
  } catch (error) {
    console.error("COD payment collection error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : "Internal server error",
    });
  } finally {
    await session.endSession();
  }
};

const initiateOnlinePayment = async (req, res) => {
  let paymentLockToken = null;
  let paymentLockOrderId = null;
  try {
    const { orderId } = req.body;

    // 1. Validate order ID
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    // 2. Find customer's order
    const order = await Order.findOne({
      _id: orderId,
      user: req.user._id,
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // 3. Validate order
    if (order.paymentMethod !== "ONLINE") {
      return res.status(400).json({
        success: false,
        message: "This order does not use online payment",
      });
    }

    if (order.orderStatus !== "pending_payment") {
      return res.status(400).json({
        success: false,
        message: "Order is not waiting for payment",
      });
    }

    // 4. Acquire atomic payment initiation lock

    paymentLockToken = crypto.randomUUID();

    const now = new Date();

    const lockExpiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    const lockedOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        user: req.user._id,
        orderStatus: "pending_payment",
        reservationStatus: "reserved",
        reservationExpiresAt: { $gt: now },

        $or: [
          { "paymentInitiationLock.token": null },
          {
            "paymentInitiationLock.expiresAt": {
              $lte: now,
            },
          },
        ],
      },
      {
        $set: {
          "paymentInitiationLock.token": paymentLockToken,
          "paymentInitiationLock.expiresAt": lockExpiresAt,
        },
      },
      {
        new: true,
      },
    );

    if (!lockedOrder) {
      paymentLockToken = null;

      return res.status(409).json({
        success: false,
        message:
          "Payment initiation is already in progress. Please try again shortly.",
      });
    }

    paymentLockOrderId = lockedOrder._id;

    // 4. Find latest payment attempt
    let payment = await Payment.findOne({
      order: order._id,
      user: req.user._id,
      paymentMethod: "ONLINE",
      gateway: "shurjopay",
    }).sort({ createdAt: -1 });

    // 5. Create new attempt if previous attempt failed/cancelled
    if (!payment || ["failed", "cancelled"].includes(payment.status)) {
      const transactionId = `TXN-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)
        .toUpperCase()}`;

      payment = await Payment.create({
        order: order._id,
        user: req.user._id,
        paymentMethod: "ONLINE",
        gateway: "shurjopay",
        amount: order.totalPrice,
        currency: "BDT",
        status: "initiated",
        transactionId,
      });
    }

    // 6. Prevent duplicate active payment initiation
    if (payment.status !== "initiated") {
      return res.status(409).json({
        success: false,
        message: "An active payment attempt already exists",
      });
    }

    if (payment.gatewayReference) {
      return res.status(409).json({
        success: false,
        message: "Payment session already exists",
      });
    }

    // 5. Get customer information
    const user = await User.findById(req.user._id).select("email");

    if (!user || !user.email) {
      return res.status(400).json({
        success: false,
        message: "Customer email is required",
      });
    }

    // 6. Generate ShurjoPay token
    const auth = await getShurjoPayToken();

    // 7. Prepare payment request
    const formData = new FormData();

    formData.append("prefix", process.env.SHURJOPAY_PREFIX);
    formData.append("token", auth.token);
    formData.append("store_id", String(auth.storeId));

    // Payment amount is stored in paisa.
    // ShurjoPay expects BDT.

    if (payment.amount !== order.totalPrice) {
      return res.status(400).json({
        success: false,
        message: "Payment amount does not match order total",
      });
    }
    formData.append("amount", (payment.amount / 100).toFixed(2));

    // Backend-generated merchant transaction ID
    formData.append("order_id", payment.transactionId);

    formData.append("currency", "BDT");

    formData.append(
      "return_url",
      `${process.env.SERVER_URL}/api/payments/shurjopay/return`,
    );

    formData.append("cancel_url", `${process.env.CLIENT_URL}/payment/cancel`);

    formData.append("customer_name", order.shippingAddress.fullName);

    formData.append("customer_address", order.shippingAddress.address);

    formData.append("customer_email", user.email);
    formData.append("customer_phone", order.shippingAddress.phone);

    formData.append("customer_city", order.shippingAddress.city);
    formData.append(
      "customer_post_code",
      order.shippingAddress.postalCode || "0000",
    );

    formData.append(
      "customer_country",
      order.shippingAddress.country || "Bangladesh",
    );

    formData.append("client_ip", req.ip);

    // 8. Send request to ShurjoPay
    const response = await fetch(
      `${process.env.SHURJOPAY_BASE_URL}/secret-pay`,
      {
        method: "POST",
        headers: {
          Authorization: `${auth.tokenType || "Bearer"} ${auth.token}`,
          Accept: "application/json",
        },
        body: formData,
      },
    );

    const data = await response.json();

    if (!response.ok || !data.checkout_url || !data.sp_order_id) {
      console.error("ShurjoPay initiation failed:", data);

      // Mark payment attempt as failed
      payment.status = "failed";
      payment.failureReason =
        data?.message || "ShurjoPay payment initiation failed";

      await payment.save();

      return res.status(502).json({
        success: false,
        message: "Failed to initiate payment. Please try again.",
      });
    }
    // 9. Update Payment record
    payment.gatewayReference = data.sp_order_id;
    payment.status = "pending";
    payment.initiatedAt = new Date();

    await payment.save();

    // 10. Send checkout URL to frontend
    return res.status(200).json({
      success: true,
      message: "Payment initiated successfully",
      data: {
        paymentId: payment._id,
        orderId: order._id,
        transactionId: payment.transactionId,
        gatewayReference: payment.gatewayReference,
        checkoutUrl: data.checkout_url,
        amount: payment.amount,
        currency: payment.currency,
        paymentStatus: payment.status,
      },
    });
  } catch (error) {
    console.error("Online Payment Initiation Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to initiate online payment",
    });
  } finally {
    // Release payment initiation lock

    if (paymentLockToken && paymentLockOrderId) {
      try {
        await Order.updateOne(
          {
            _id: paymentLockOrderId,
            "paymentInitiationLock.token": paymentLockToken,
          },
          {
            $set: {
              "paymentInitiationLock.token": null,
              "paymentInitiationLock.expiresAt": null,
            },
          },
        );
      } catch (lockError) {
        console.error("Payment Lock Release Error:", lockError);
      }
    }
  }
};

const handleShurjoPayReturn = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    // 1. Get ShurjoPay payment ID from callback
    const shurjoPayOrderId = req.body?.order_id || req.query?.order_id;

    if (!shurjoPayOrderId) {
      return res.status(400).json({
        success: false,
        message: "ShurjoPay order ID is missing",
      });
    }

    // 2. Find our Payment using ShurjoPay reference
    const payment = await Payment.findOne({
      gateway: "shurjopay",
      gatewayReference: shurjoPayOrderId,
      paymentMethod: "ONLINE",
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
    }

    // 3. Get Order
    const order = await Order.findById(payment.order);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Prevent duplicate successful callback processing
    if (payment.status === "successful") {
      return res.redirect(
        `${process.env.CLIENT_URL}/payment/result?orderId=${order._id}`,
      );
    }

    // 5. Get ShurjoPay authentication token
    const auth = await getShurjoPayToken();

    // 6. Verify transaction directly with ShurjoPay
    const verificationResponse = await fetch(
      `${process.env.SHURJOPAY_BASE_URL}/verification`,
      {
        method: "POST",
        headers: {
          Authorization: `${auth.tokenType || "Bearer"} ${auth.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          order_id: shurjoPayOrderId,
        }),
      },
    );

    if (!verificationResponse.ok) {
      throw new Error("ShurjoPay verification request failed");
    }

    const verificationData = await verificationResponse.json();

    // Documentation returns an array of transactions
    const verifiedPayment = Array.isArray(verificationData)
      ? verificationData[0]
      : verificationData;

    if (!verifiedPayment) {
      throw new Error("ShurjoPay returned an empty verification response");
    }

    // 7. Verify merchant transaction ID
    if (verifiedPayment.customer_order_id !== payment.transactionId) {
      return res.status(400).json({
        success: false,
        message: "Transaction ID does not match",
      });
    }

    if (verifiedPayment.order_id !== payment.gatewayReference) {
      return res.status(400).json({
        success: false,
        message: "Gateway order ID mismatch",
      });
    }

    // 8. Verify amount and currency
    const verifiedAmountInPaisa = Math.round(
      Number(verifiedPayment.amount) * 100,
    );

    if (
      !Number.isSafeInteger(verifiedAmountInPaisa) ||
      verifiedAmountInPaisa !== payment.amount ||
      verifiedPayment.currency !== "BDT"
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment amount or currency mismatch",
      });
    }

    // 9. Check ShurjoPay verification status
    const isSuccessful = String(verifiedPayment.sp_code) === "1000";

    const isCancelled = String(verifiedPayment.sp_code) === "1002";

    // 10. Update Payment and Order atomically
    await session.withTransaction(async () => {
      const currentPayment = await Payment.findById(payment._id).session(
        session,
      );

      const currentOrder = await Order.findById(order._id).session(session);

      if (!currentPayment || !currentOrder) {
        throw new Error("Payment or Order no longer exists");
      }

      // Another callback may already have processed this payment
      if (currentPayment.status === "successful") {
        return;
      }

      if (currentPayment.status !== "pending") {
        throw new Error("Payment is not in a verifiable pending state");
      }

      if (isSuccessful) {
        currentPayment.status = "successful";
        currentPayment.verifiedAt = new Date();
        currentPayment.paidAt = new Date();

        currentOrder.paymentStatus = "paid";
        currentOrder.paidAt = new Date();
        currentOrder.orderStatus = "placed";
        currentOrder.reservationStatus = "committed";
      } else {
        currentPayment.status = isCancelled ? "cancelled" : "failed";
        currentPayment.verifiedAt = new Date();
        currentPayment.failureReason =
          verifiedPayment.sp_message ||
          verifiedPayment.transaction_status ||
          "Payment was not successful";

        currentOrder.paymentStatus = "failed";
      }

      await currentPayment.save({ session });
      await currentOrder.save({ session });
    });

    // 11. Send response
    // Redirect customer to frontend payment result page
    return res.redirect(
      `${process.env.CLIENT_URL}/payment/result?orderId=${order._id}`,
    );
  } catch (error) {
    console.error("ShurjoPay Return Error:", error);

    return res.status(500).json({
      success: false,
      message: "Payment verification failed",
    });
  } finally {
    await session.endSession();
  }
};

const handleShurjoPayIPN = async (req, res) => {
  let session;

  try {
    // 1. Receive ShurjoPay order ID
    const shurjoPayOrderId = req.body?.order_id || req.query?.order_id;

    if (!shurjoPayOrderId) {
      return res.status(400).json({
        success: false,
        message: "ShurjoPay order ID is required",
      });
    }

    // 2. Find payment
    const payment = await Payment.findOne({
      gateway: "shurjopay",
      gatewayReference: shurjoPayOrderId,
      paymentMethod: "ONLINE",
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found",
      });
    }

    // 3. Idempotency check
    if (payment.status === "successful") {
      return res.status(200).json({
        success: true,
        message: "Payment already verified",
      });
    }

    // 4. Verify payment with ShurjoPay
    const auth = await getShurjoPayToken();

    const verificationResponse = await fetch(
      `${process.env.SHURJOPAY_BASE_URL}/verification`,
      {
        method: "POST",
        headers: {
          Authorization: `${auth.tokenType || "Bearer"} ${auth.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          order_id: shurjoPayOrderId,
        }),
      },
    );

    if (!verificationResponse.ok) {
      throw new Error("ShurjoPay verification request failed");
    }

    const verificationData = await verificationResponse.json();

    const verifiedPayment = Array.isArray(verificationData)
      ? verificationData.find(
          (item) =>
            item.order_id === payment.gatewayReference &&
            item.customer_order_id === payment.transactionId,
        )
      : verificationData;

    if (!verifiedPayment) {
      return res.status(400).json({
        success: false,
        message: "Verified payment not found",
      });
    }

    // 5. Verify transaction details
    const verifiedAmountInPaisa = Math.round(
      Number(verifiedPayment.amount) * 100,
    );

    if (
      verifiedPayment.customer_order_id !== payment.transactionId ||
      verifiedPayment.order_id !== payment.gatewayReference ||
      !Number.isSafeInteger(verifiedAmountInPaisa) ||
      verifiedAmountInPaisa !== payment.amount ||
      verifiedPayment.currency !== "BDT"
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment verification details mismatch",
      });
    }

    // 6. Check gateway status
    const isSuccessful = String(verifiedPayment.sp_code) === "1000";

    const isCancelled = String(verifiedPayment.sp_code) === "1002";

    if (
      !isSuccessful &&
      !isCancelled &&
      String(verifiedPayment.sp_code) !== "1001"
    ) {
      return res.status(400).json({
        success: false,
        message: "Unknown payment status",
      });
    }

    // 7. Update Payment and Order atomically
    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      const currentPayment = await Payment.findById(payment._id).session(
        session,
      );

      const currentOrder = await Order.findById(payment.order).session(session);

      if (!currentPayment || !currentOrder) {
        throw new Error("Payment or order not found");
      }

      // Another callback may have completed the payment
      if (currentPayment.status === "successful") {
        return;
      }

      if (currentPayment.status !== "pending") {
        throw new Error("Payment is not in pending state");
      }

      currentPayment.status = isSuccessful
        ? "successful"
        : isCancelled
          ? "cancelled"
          : "failed";

      currentPayment.verifiedAt = new Date();

      if (isSuccessful) {
        currentPayment.paidAt = new Date();
        currentOrder.paymentStatus = "paid";
        currentOrder.paidAt = new Date();
        currentOrder.orderStatus = "placed";
        currentOrder.reservationStatus = "committed";
      } else {
        currentPayment.failureReason =
          verifiedPayment.sp_message || "Payment failed";

        currentOrder.paymentStatus = "failed";
      }

      await currentPayment.save({ session });
      await currentOrder.save({ session });
    });

    return res.status(200).json({
      success: true,
      message: "IPN processed successfully",
    });
  } catch (error) {
    console.error("ShurjoPay IPN Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to process payment notification",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

module.exports = {
  collectCodPayment,
  initiateOnlinePayment,
  handleShurjoPayReturn,
  handleShurjoPayIPN,
};
