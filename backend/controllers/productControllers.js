const mongoose = require("mongoose");

const Product = require("../model/Product");
const Category = require("../model/Category");
const cloudinary = require("../config/cloudinary");

const generateSlug = (value) => {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

const uploadToCloudinary = (fileBuffer) => {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "ecommerce/products",
        resource_type: "image",
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      },
    );

    stream.end(fileBuffer);
  });
};

const deleteCloudinaryImages = async (publicIds) => {
  const results = await Promise.allSettled(
    publicIds.map((publicId) => cloudinary.uploader.destroy(publicId)),
  );

  return results;
};

const createProduct = async (req, res) => {
  let uploadedImages = [];

  try {
    const {
      name,
      description,
      price,
      originalPrice,
      sku,
      brand,
      category,
      stock = 0,
      isFeatured = false,
      metaTitle,
      metaDescription,
    } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof description !== "string" ||
      !description.trim() ||
      price === undefined ||
      price === "" ||
      typeof sku !== "string" ||
      !sku.trim() ||
      !category
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required fields",
      });
    }

    if (name.trim().length < 3 || name.trim().length > 150) {
      return res.status(400).json({
        success: false,
        message: "Product name must be between 3 and 150 characters",
      });
    }

    if (description.trim().length > 5000) {
      return res.status(400).json({
        success: false,
        message: "Description cannot exceed 5000 characters",
      });
    }

    const productPrice = Number(price);

    if (!Number.isFinite(productPrice) || productPrice < 0) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid product price",
      });
    }

    let productOriginalPrice;

    if (originalPrice !== undefined && originalPrice !== "") {
      productOriginalPrice = Number(originalPrice);

      if (
        !Number.isFinite(productOriginalPrice) ||
        productOriginalPrice < productPrice
      ) {
        return res.status(400).json({
          success: false,
          message: "Original price must be greater than or equal to price",
        });
      }
    }

    const productStock = Number(stock);

    if (!Number.isInteger(productStock) || productStock < 0) {
      return res.status(400).json({
        success: false,
        message: "Stock must be a non-negative integer",
      });
    }

    let featuredValue = isFeatured;

    if (typeof featuredValue === "string") {
      if (!["true", "false"].includes(featuredValue)) {
        return res.status(400).json({
          success: false,
          message: "isFeatured must be true or false",
        });
      }

      featuredValue = featuredValue === "true";
    }

    if (typeof featuredValue !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Invalid isFeatured value",
      });
    }

    const normalizedSKU = sku.trim().toUpperCase();

    const existingSKU = await Product.findOne({
      sku: normalizedSKU,
    });

    if (existingSKU) {
      return res.status(409).json({
        success: false,
        message: "Product with this SKU already exists",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(category)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    const existingCategory = await Category.findOne({
      _id: category,
      isActive: true,
    });

    if (!existingCategory) {
      return res.status(404).json({
        success: false,
        message: "Category not found or inactive",
      });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one product image is required",
      });
    }

    const baseSlug = generateSlug(name);

    if (!baseSlug) {
      return res.status(400).json({
        success: false,
        message:
          "Product name must contain English letters or numbers for slug generation",
      });
    }

    let slug = baseSlug;
    let counter = 1;

    while (await Product.exists({ slug })) {
      slug = `${baseSlug}-${counter}`;
      counter++;
    }

    for (const file of req.files) {
      const result = await uploadToCloudinary(file.buffer);

      uploadedImages.push({
        url: result.secure_url,
        publicId: result.public_id,
      });
    }

    const product = await Product.create({
      name: name.trim(),
      slug,
      description: description.trim(),
      price: productPrice,
      ...(productOriginalPrice !== undefined && {
        originalPrice: productOriginalPrice,
      }),
      sku: normalizedSKU,
      brand: typeof brand === "string" ? brand.trim() : undefined,
      category,
      images: uploadedImages,
      stock: productStock,
      isFeatured: featuredValue,
      metaTitle: typeof metaTitle === "string" ? metaTitle.trim() : undefined,
      metaDescription:
        typeof metaDescription === "string"
          ? metaDescription.trim()
          : undefined,
    });

    return res.status(201).json({
      success: true,
      message: "Product created successfully",
      product,
    });
  } catch (error) {
    if (uploadedImages.length > 0) {
      const cleanupResults = await deleteCloudinaryImages(
        uploadedImages.map((image) => image.publicId),
      );

      cleanupResults.forEach((result) => {
        if (result.status === "rejected") {
          console.error("Cloudinary cleanup failed:", result.reason);
        }
      });
    }

    console.error("Create Product Error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Product SKU or slug already exists",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Internal server error while creating product",
    });
  }
};

// get Product By pagination Mathod

const getAllProducts = async (req, res) => {
  try {
    const {
      page = "1",
      limit = "10",
      search,
      category,
      minPrice,
      maxPrice,
      brand,
      sort = "newest",
    } = req.query;

    // Validate query parameter types
    const queryValues = [
      page,
      limit,
      search,
      category,
      minPrice,
      maxPrice,
      brand,
      sort,
    ];

    if (
      queryValues.some(
        (value) =>
          value !== undefined && typeof value !== "string"
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid query parameters",
      });
    }

    // Validate pagination
    const pageNumber = Number(page);
    const limitNumber = Number(limit);

    if (
      !Number.isSafeInteger(pageNumber) ||
      pageNumber < 1 ||
      !Number.isSafeInteger(limitNumber) ||
      limitNumber < 1 ||
      limitNumber > 50
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid page or limit",
      });
    }

    // Validate sorting
    const sortOptions = {
      newest: { createdAt: -1, _id: -1 },
      oldest: { createdAt: 1, _id: 1 },
      "price-low": { price: 1, _id: 1 },
      "price-high": { price: -1, _id: -1 },
      rating: { ratings: -1, _id: -1 },
    };

    if (!Object.hasOwn(sortOptions, sort)) {
      return res.status(400).json({
        success: false,
        message: "Invalid sort option",
      });
    }

    // Base filter
    const filter = {
      isActive: true,
    };

    // Get active categories
    const activeCategories = await Category.find({
      isActive: true,
    })
      .select("_id")
      .lean();

    const categoryIds = activeCategories.map(
      (item) => item._id
    );

    filter.category = {
      $in: categoryIds,
    };

    // Category filter
    if (category !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(category)) {
        return res.status(400).json({
          success: false,
          message: "Invalid category ID",
        });
      }

      const requestedCategoryId =
        new mongoose.Types.ObjectId(category);

      const isActiveCategory = categoryIds.some(
        (id) => id.equals(requestedCategoryId)
      );

      filter.category = isActiveCategory
        ? requestedCategoryId
        : { $in: [] };
    }

    // Search by name, brand or description
    if (search !== undefined) {
      const searchTerm = search.trim();

      if (searchTerm.length > 100) {
        return res.status(400).json({
          success: false,
          message: "Search term is too long",
        });
      }

      if (searchTerm) {
        const escapedSearch = searchTerm.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );

        filter.$or = [
          {
            name: {
              $regex: escapedSearch,
              $options: "i",
            },
          },
          {
            brand: {
              $regex: escapedSearch,
              $options: "i",
            },
          },
          {
            description: {
              $regex: escapedSearch,
              $options: "i",
            },
          },
        ];
      }
    }

    // Brand filter
    if (brand !== undefined && brand.trim()) {
      const escapedBrand = brand.trim().replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      filter.brand = {
        $regex: `^${escapedBrand}$`,
        $options: "i",
      };
    }

    // Price filter
    const priceFilter = {};

    if (minPrice !== undefined) {
      const min = Number(minPrice);

      if (
        minPrice.trim() === "" ||
        !Number.isFinite(min) ||
        min < 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid minimum price",
        });
      }

      priceFilter.$gte = min;
    }

    if (maxPrice !== undefined) {
      const max = Number(maxPrice);

      if (
        maxPrice.trim() === "" ||
        !Number.isFinite(max) ||
        max < 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid maximum price",
        });
      }

      priceFilter.$lte = max;
    }

    if (
      priceFilter.$gte !== undefined &&
      priceFilter.$lte !== undefined &&
      priceFilter.$gte > priceFilter.$lte
    ) {
      return res.status(400).json({
        success: false,
        message: "Minimum price cannot exceed maximum price",
      });
    }

    if (Object.keys(priceFilter).length > 0) {
      filter.price = priceFilter;
    }

    // Pagination
    const skip = (pageNumber - 1) * limitNumber;

    // Fetch products and count simultaneously
    const [totalProducts, products] = await Promise.all([
      Product.countDocuments(filter),

      Product.find(filter)
        .select(
          "name slug price originalPrice sku brand category images ratings numOfReviews stock createdAt"
        )
        .populate("category", "name slug")
        .sort(sortOptions[sort])
        .skip(skip)
        .limit(limitNumber)
        .lean(),
    ]);

    const totalPages = Math.ceil(
      totalProducts / limitNumber
    );

    return res.status(200).json({
      success: true,
      message: "Products fetched successfully",
      currentPage: pageNumber,
      limit: limitNumber,
      totalProducts,
      totalPages,
      hasNextPage: pageNumber < totalPages,
      hasPrevPage: pageNumber > 1 && pageNumber <= totalPages,
      filters: {
        search: search?.trim() || null,
        category: category || null,
        minPrice: minPrice ?? null,
        maxPrice: maxPrice ?? null,
        brand: brand?.trim() || null,
        sort,
      },
      products,
    });
  } catch (error) {
    console.error("Get All Products Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch products",
    });
  }
};


// get Single Product

const getProductById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const product = await Product.findOne({
      _id: id,
      isActive: true,
    })
      .populate({
        path: "category",
        match: {
          isActive: true,
        },
        select: "name slug description",
      })
      .select("-__v");

    if (!product || !product.category) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      product,
    });
  } catch (error) {
    console.error("Get Product By ID Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error while fetching product",
    });
  }
};

const updateProduct = async (req, res) => {
  let newUploadedImages = [];

  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const product = await Product.findById(id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const {
      name,
      description,
      price,
      originalPrice,
      sku,
      brand,
      category,
      isFeatured,
      metaTitle,
      metaDescription,
    } = req.body;

    if (
      req.body.stock !== undefined ||
      req.body.ratings !== undefined ||
      req.body.numOfReviews !== undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "Stock and review fields cannot be updated here",
      });
    }

    if (name !== undefined) {
      if (
        typeof name !== "string" ||
        name.trim().length < 3 ||
        name.trim().length > 150
      ) {
        return res.status(400).json({
          success: false,
          message: "Product name must be between 3 and 150 characters",
        });
      }

      const newSlug = generateSlug(name);

      const existingSlug = await Product.findOne({
        slug: newSlug,
        _id: { $ne: id },
      });

      if (existingSlug) {
        return res.status(409).json({
          success: false,
          message: "A product with this name already exists",
        });
      }

      product.name = name;
      product.slug = newSlug;
    }

    if (description !== undefined) {
      if (
        typeof description !== "string" ||
        description.trim().length === 0 ||
        description.trim().length > 5000
      ) {
        return res.status(400).json({
          success: false,
          message: "Description must be between 1 and 5000 characters",
        });
      }

      product.description = description;
    }

    if (price !== undefined) {
      const parsedPrice = Number(price);

      if (price === "" || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid product price",
        });
      }

      product.price = parsedPrice;
    }

    if (originalPrice !== undefined) {
      if (originalPrice === "") {
        product.originalPrice = undefined;
      } else {
        const parsedOriginalPrice = Number(originalPrice);

        if (!Number.isFinite(parsedOriginalPrice) || parsedOriginalPrice < 0) {
          return res.status(400).json({
            success: false,
            message: "Please provide a valid original price",
          });
        }

        product.originalPrice = parsedOriginalPrice;
      }
    }

    if (sku !== undefined) {
      if (typeof sku !== "string" || !sku.trim()) {
        return res.status(400).json({
          success: false,
          message: "SKU cannot be empty",
        });
      }

      const existingSKU = await Product.findOne({
        sku: sku.trim().toUpperCase(),
        _id: { $ne: id },
      });

      if (existingSKU) {
        return res.status(409).json({
          success: false,
          message: "This SKU is already in use",
        });
      }

      product.sku = sku;
    }

    if (brand !== undefined) {
      product.brand = brand;
    }

    if (category !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(category)) {
        return res.status(400).json({
          success: false,
          message: "Invalid category ID",
        });
      }

      const existingCategory = await Category.findOne({
        _id: category,
        isActive: true,
      });

      if (!existingCategory) {
        return res.status(404).json({
          success: false,
          message: "Active category not found",
        });
      }

      product.category = category;
    }

    if (isFeatured !== undefined) {
      if (isFeatured !== "true" && isFeatured !== "false") {
        return res.status(400).json({
          success: false,
          message: "isFeatured must be true or false",
        });
      }

      product.isFeatured = isFeatured === "true";
    }

    if (metaTitle !== undefined) {
      product.metaTitle = metaTitle;
    }

    if (metaDescription !== undefined) {
      product.metaDescription = metaDescription;
    }

    if (req.files && req.files.length > 0) {
      newUploadedImages = await Promise.all(
        req.files.map((file) => uploadToCloudinary(file.buffer)),
      );

      product.images = newUploadedImages;
    }

    await product.save();

    if (newUploadedImages.length > 0) {
      const oldPublicIds = product.images
        .filter(
          (image) =>
            !newUploadedImages.some(
              (newImage) => newImage.publicId === image.publicId,
            ),
        )
        .map((image) => image.publicId);

      await deleteCloudinaryImages(oldPublicIds);
    }

    return res.status(200).json({
      success: true,
      message: "Product updated successfully",
      product,
    });
  } catch (error) {
    if (newUploadedImages.length > 0) {
      await deleteCloudinaryImages(
        newUploadedImages.map((image) => image.publicId),
      );
    }

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Product name, slug or SKU already exists",
      });
    }

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Update Product Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error while updating product",
    });
  }
};

const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const product = await Product.findById(id);

    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    product.isActive = false;

    await product.save();

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully",
      productId: product._id,
    });
  } catch (error) {
    console.error("Delete Product Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error while deleting product",
    });
  }
};

module.exports = {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
};
