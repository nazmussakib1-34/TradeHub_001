
const getShurjoPayToken = async () => {
  try {
    const response = await fetch(
      `${process.env.SHURJOPAY_BASE_URL}/get_token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          username: process.env.SHURJOPAY_USERNAME,
          password: process.env.SHURJOPAY_PASSWORD,
        }),
      },
    );

    const data = await response.json();

    if (!response.ok || !data.token) {
      throw new Error(
        data.message || "Failed to generate shurjoPay token",
      );
    }

    return {
      token: data.token,
      storeId: data.store_id,
      tokenType: data.token_type,
    };
  } catch (error) {
    throw new Error(`shurjoPay authentication failed: ${error.message}`);
  }
};

module.exports = { getShurjoPayToken };
