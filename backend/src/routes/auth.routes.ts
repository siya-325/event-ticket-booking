import { Router } from 'express';
import {
  getCurrentUser,
  login,
  register,
} from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/async-handler';
import { loginSchema, registerSchema } from '../validators/auth.validator';

const authRouter = Router();

authRouter.post(
  '/register',
  validateBody(registerSchema),
  asyncHandler(register),
);
authRouter.post('/login', validateBody(loginSchema), asyncHandler(login));
authRouter.get('/me', authenticate, getCurrentUser);

export default authRouter;
