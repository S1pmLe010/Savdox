import mongoose from 'mongoose';
import { Category } from './category.model.js';
import { AppError } from '../../utils/app-error.js';
import { slugify } from '../../utils/text.js';

export function toPublicCategory(category) {
  return {
    id: category._id.toString(),
    name: category.name,
    slug: category.slug,
    parentId: category.parentId ? category.parentId.toString() : null,
    icon: category.icon ?? null,
    sortOrder: category.sortOrder,
  };
}

export function toAdminCategory(category) {
  return {
    ...toPublicCategory(category),
    isActive: category.isActive,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

/** Nests a flat, already-sorted list into roots with `children`. */
export function buildCategoryTree(categories) {
  const byId = new Map(categories.map((c) => [c.id, { ...c, children: [] }]));
  const roots = [];
  for (const node of byId.values()) {
    const parent = node.parentId && byId.get(node.parentId);
    if (parent) parent.children.push(node);
    else if (!node.parentId) roots.push(node);
  }
  return roots;
}

const SORT = { sortOrder: 1, name: 1 };

export async function listActiveCategories() {
  const categories = await Category.find({ isActive: true }).sort(SORT).lean();
  // Hide subcategories whose parent is inactive.
  const activeIds = new Set(categories.map((c) => c._id.toString()));
  return categories.filter((c) => !c.parentId || activeIds.has(c.parentId.toString())).map(toPublicCategory);
}

export async function getActiveCategoryBySlug(slug) {
  const category = await Category.findOne({ slug, isActive: true }).lean();
  if (!category) throw AppError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  if (category.parentId) {
    const parentActive = await Category.exists({ _id: category.parentId, isActive: true });
    if (!parentActive) throw AppError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  }
  return toPublicCategory(category);
}

export async function listAllCategories() {
  const categories = await Category.find().sort(SORT).lean();
  return categories.map(toAdminCategory);
}

/**
 * Validates that every id is an existing, active category.
 * @param {string[]} ids
 */
export async function assertActiveCategories(ids) {
  const unique = [...new Set(ids.map(String))];
  if (unique.length === 0) return;
  const found = await Category.find({ _id: { $in: unique }, isActive: true }, { _id: 1, parentId: 1 }).lean();
  if (found.length !== unique.length) {
    throw AppError.badRequest('One or more categories do not exist or are inactive', undefined, 'INVALID_CATEGORY');
  }
}

/** The category id itself plus its active subcategories (for listing filters). */
export async function getCategoryWithChildrenIds(categoryId) {
  const children = await Category.find({ parentId: categoryId, isActive: true }, { _id: 1 }).lean();
  return [new mongoose.Types.ObjectId(String(categoryId)), ...children.map((c) => c._id)];
}

async function assertValidParent(parentId, selfId) {
  if (!parentId) return;
  if (selfId && String(parentId) === String(selfId)) {
    throw AppError.badRequest('A category cannot be its own parent', undefined, 'INVALID_PARENT');
  }
  const parent = await Category.findById(parentId).lean();
  if (!parent) throw AppError.badRequest('Parent category not found', undefined, 'INVALID_PARENT');
  if (parent.parentId) {
    throw AppError.badRequest('Only two category levels are supported', undefined, 'INVALID_PARENT');
  }
}

function rethrowDuplicateSlug(error) {
  if (error?.code === 11000) throw AppError.conflict('Category slug is already in use', 'CATEGORY_SLUG_TAKEN');
  throw error;
}

export async function createCategory(input) {
  const slug = input.slug ?? slugify(input.name);
  if (!slug) throw AppError.badRequest('Cannot derive a slug from the name; provide one', undefined, 'SLUG_REQUIRED');
  await assertValidParent(input.parentId);
  try {
    const category = await Category.create({ ...input, slug, parentId: input.parentId ?? null });
    return toAdminCategory(category);
  } catch (error) {
    return rethrowDuplicateSlug(error);
  }
}

export async function updateCategory(categoryId, patch) {
  const category = await Category.findById(categoryId);
  if (!category) throw AppError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  if (patch.parentId) {
    await assertValidParent(patch.parentId, categoryId);
    if (await Category.exists({ parentId: categoryId })) {
      throw AppError.badRequest('A category with subcategories cannot become a subcategory', undefined, 'INVALID_PARENT');
    }
  }

  category.set(patch);
  try {
    await category.save();
  } catch (error) {
    rethrowDuplicateSlug(error);
  }
  return toAdminCategory(category);
}
