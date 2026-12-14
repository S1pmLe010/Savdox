import { sendSuccess } from '../../utils/api-response.js';

/** @param {ReturnType<import('./product.service.js').createProductService>} productService */
export function createProductController(productService) {
  return {
    // Public
    async list(req, res) {
      const { products, meta } = await productService.listPublicProducts(req.validated.query);
      return sendSuccess(res, { products }, { meta });
    },
    async get(req, res) {
      return sendSuccess(res, { product: await productService.getPublicProduct(req.validated.params.productId) });
    },

    // Seller
    async create(req, res) {
      return sendSuccess(res, { product: await productService.createProduct(req.user, req.body) }, { statusCode: 201 });
    },
    async listOwn(req, res) {
      const { products, meta } = await productService.listSellerProducts(req.user, req.validated.query);
      return sendSuccess(res, { products }, { meta });
    },
    async getOwn(req, res) {
      return sendSuccess(res, { product: await productService.getSellerProduct(req.user, req.validated.params.productId) });
    },
    async updateOwn(req, res) {
      const product = await productService.updateSellerProduct(req.user, req.validated.params.productId, req.body);
      return sendSuccess(res, { product });
    },
    async addImage(req, res) {
      const product = await productService.addImage(req.user, req.validated.params.productId, req.image);
      return sendSuccess(res, { product }, { statusCode: 201 });
    },
    async removeImage(req, res) {
      const { productId, imageId } = req.validated.params;
      return sendSuccess(res, { product: await productService.removeImage(req.user, productId, imageId) });
    },
  };
}
