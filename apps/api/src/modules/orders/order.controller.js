import { sendSuccess } from '../../utils/api-response.js';
import * as orderService from './order.service.js';

export async function createOrder(req, res) {
  const { order, replayed } = await orderService.checkout(req.user, { ...req.body, idempotencyKey: req.idempotencyKey });
  res.set('Idempotent-Replayed', String(replayed));
  return sendSuccess(res, { order }, { statusCode: replayed ? 200 : 201 });
}

export async function listMyOrders(req, res) {
  const { orders, meta } = await orderService.listMyOrders(req.user, req.validated.query);
  return sendSuccess(res, { orders }, { meta });
}

export async function getMyOrder(req, res) {
  return sendSuccess(res, { order: await orderService.getMyOrder(req.user, req.validated.params.orderId) });
}

export async function cancelMyOrder(req, res) {
  const order = await orderService.cancelMyOrder(req.user, req.validated.params.orderId, req.body);
  return sendSuccess(res, { order });
}

export async function listSellerOrders(req, res) {
  const { orders, meta } = await orderService.listSellerOrders(req.user, req.validated.query);
  return sendSuccess(res, { orders }, { meta });
}

export async function getSellerOrder(req, res) {
  return sendSuccess(res, { order: await orderService.getSellerOrder(req.user, req.validated.params.orderId) });
}

export async function updateSellerOrderStatus(req, res) {
  const order = await orderService.updateSellerOrderStatus(req.user, req.validated.params.orderId, req.body);
  return sendSuccess(res, { order });
}
