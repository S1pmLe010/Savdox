import { sendSuccess } from '../../utils/api-response.js';
import * as cartService from './cart.service.js';

export async function getCart(req, res) {
  return sendSuccess(res, { cart: await cartService.getCart(req.user) });
}

export async function addItem(req, res) {
  return sendSuccess(res, { cart: await cartService.addItem(req.user, req.body) });
}

export async function updateItem(req, res) {
  const cart = await cartService.updateItemQuantity(req.user, req.validated.params.productId, req.body.quantity);
  return sendSuccess(res, { cart });
}

export async function removeItem(req, res) {
  return sendSuccess(res, { cart: await cartService.removeItem(req.user, req.validated.params.productId) });
}

export async function clearCart(req, res) {
  return sendSuccess(res, { cart: await cartService.clearCart(req.user) });
}
