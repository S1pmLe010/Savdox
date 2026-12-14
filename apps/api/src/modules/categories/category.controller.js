import { sendSuccess } from '../../utils/api-response.js';
import * as categoryService from './category.service.js';

export async function listCategories(req, res) {
  const categories = await categoryService.listActiveCategories();
  const data = req.validated.query.tree ? categoryService.buildCategoryTree(categories) : categories;
  return sendSuccess(res, { categories: data });
}

export async function getCategory(req, res) {
  return sendSuccess(res, { category: await categoryService.getActiveCategoryBySlug(req.validated.params.slug) });
}

export async function adminListCategories(_req, res) {
  return sendSuccess(res, { categories: await categoryService.listAllCategories() });
}

export async function adminCreateCategory(req, res) {
  return sendSuccess(res, { category: await categoryService.createCategory(req.body) }, { statusCode: 201 });
}

export async function adminUpdateCategory(req, res) {
  const category = await categoryService.updateCategory(req.validated.params.categoryId, req.body);
  return sendSuccess(res, { category });
}
