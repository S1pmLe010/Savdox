import { sendSuccess } from '../../utils/api-response.js';

/** @param {ReturnType<import('./store.service.js').createStoreService>} storeService */
export function createStoreController(storeService) {
  return {
    // Public
    async list(req, res) {
      const { stores, meta } = await storeService.listPublicStores(req.validated.query);
      return sendSuccess(res, { stores }, { meta });
    },
    async getBySlug(req, res) {
      return sendSuccess(res, { store: await storeService.getPublicStore(req.validated.params.slug) });
    },

    // Seller
    async create(req, res) {
      return sendSuccess(res, { store: await storeService.createStore(req.user, req.body) }, { statusCode: 201 });
    },
    async listOwn(req, res) {
      return sendSuccess(res, { stores: await storeService.listOwnStores(req.user) });
    },
    async getOwn(req, res) {
      return sendSuccess(res, { store: await storeService.getOwnStore(req.validated.params.storeId, req.user) });
    },
    async updateOwn(req, res) {
      const store = await storeService.updateOwnStore(req.validated.params.storeId, req.user, req.body);
      return sendSuccess(res, { store });
    },
    async uploadLogo(req, res) {
      return sendSuccess(res, { store: await storeService.setLogo(req.validated.params.storeId, req.user, req.image) });
    },

    // Admin
    async adminList(req, res) {
      const { stores, meta } = await storeService.adminListStores(req.validated.query);
      return sendSuccess(res, { stores }, { meta });
    },
    async adminSetStatus(req, res) {
      return sendSuccess(res, { store: await storeService.adminSetStatus(req.validated.params.storeId, req.body) });
    },
  };
}
