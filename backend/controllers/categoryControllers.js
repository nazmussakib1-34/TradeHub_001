const Category = require("../model/Category");

// Convert category name into URL-friendly slug
const generateSlug = (value) => {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
};

// Create a new category
const createCategory = async (req, res) => {
  try {
    const { name, description, slug } = req.body;

    // 1. Validate category name
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Category name is required",
      });
    }

    const categoryName = name.trim();

    if (categoryName.length < 2 || categoryName.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Category name must be between 2 and 50 characters",
      });
    }

    // 2. Generate slug if client does not provide one
    const categorySlug = generateSlug(slug || categoryName);

    if (!categorySlug) {
      return res.status(400).json({
        success: false,
        message: "A valid category slug is required",
      });
    }

    // 3. Check whether slug already exists
    const existingCategory = await Category.findOne({
      slug: categorySlug,
    });

    if (existingCategory) {
      return res.status(409).json({
        success: false,
        message: "Category with this slug already exists",
      });
    }

    // 4. Create category
    const category = await Category.create({
      name: categoryName,
      slug: categorySlug,
      description: description?.trim() || "",
    });

    // 5. Send response
    return res.status(201).json({
      success: true,
      message: "Category created successfully",
      data: category,
    });
  } catch (error) {
    // Handle MongoDB duplicate key error
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Category name or slug already exists",
      });
    }

    console.error("Create Category Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const getAllCategories = async (req, res) => {
  try {
    // Fetch only active categories
    const categories = await Category.find({
      isActive: true,
    })
      .select("name slug description isActive")
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: categories.length,
      data: categories,
    });
  } catch (error) {
    console.error("Get Categories Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const getAllCategoriesForAdmin = async (req, res) => {
  try {
    const categories = await Category.find()
      .select("name slug description isActive createdAt updatedAt")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: categories.length,
      data: categories,
    });
  } catch (error) {
    console.error("Get All Categories For Admin Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const mongoose = require("mongoose");

const updateCategoryStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    // Validate category ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    // Validate status
    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    // Find category and update status
    const category = await Category.findByIdAndUpdate(
      id,
      { isActive },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Category ${
        isActive ? "activated" : "deactivated"
      } successfully`,
      data: category,
    });
  } catch (error) {
    console.error("Update Category Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const getCategoryById = async (req, res) => {
  try {
    const { id } = req.params;

    // Validate MongoDB ObjectId
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    // Find only active category
    const category = await Category.findOne({
      _id: id,
      isActive: true,
    }).lean();

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: category,
    });
  } catch (error) {
    console.error("Get Category Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const updateCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, slug } = req.body;

    // 1. Validate MongoDB ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    // 2. Validate request body
    if (name === undefined && description === undefined && slug === undefined) {
      return res.status(400).json({
        success: false,
        message: "At least one field is required to update",
      });
    }

    // 3. Find existing category
    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    // 4. Update name
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Valid category name is required",
        });
      }

      const trimmedName = name.trim();

      if (trimmedName.length < 2 || trimmedName.length > 50) {
        return res.status(400).json({
          success: false,
          message: "Category name must be between 2 and 50 characters",
        });
      }

      category.name = trimmedName;
    }

    // 5. Update description
    if (description !== undefined) {
      if (typeof description !== "string") {
        return res.status(400).json({
          success: false,
          message: "Description must be a string",
        });
      }

      category.description = description.trim();
    }

    // 6. Update slug
    if (slug !== undefined) {
      if (typeof slug !== "string" || !slug.trim()) {
        return res.status(400).json({
          success: false,
          message: "Valid slug is required",
        });
      }

      const newSlug = generateSlug(slug);

      if (!newSlug) {
        return res.status(400).json({
          success: false,
          message: "Invalid slug",
        });
      }

      category.slug = newSlug;
    }

    // 7. Save changes
    await category.save();

    return res.status(200).json({
      success: true,
      message: "Category updated successfully",
      data: category,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Category name or slug already exists",
      });
    }

    console.error("Update Category Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Validate category ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    // 2. Check whether category exists
    const category = await Category.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    // 3. Check whether products use this category
    const productExists = await Product.exists({
      category: id,
    });

    if (productExists) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete category because products are assigned to it",
      });
    }

    // 4. Delete category
    await Category.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Category deleted successfully",
    });
  } catch (error) {
    console.error("Delete Category Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

module.exports = {
  createCategory,
  getAllCategories,
  getAllCategoriesForAdmin,
  updateCategoryStatus,
  getCategoryById,
  updateCategory,
  deleteCategory
};
