import { Router } from 'express';
import { getMe } from './user.controller.js';

/** @param {{ authenticate: import('express').RequestHandler }} deps */
export function createUserRouter({ authenticate }) {
  const router = Router();
  router.get('/me', authenticate, getMe);
  return router;
}
