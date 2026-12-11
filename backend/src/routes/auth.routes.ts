import { Router } from 'express';
import { login, register } from '../controllers/auth.controller';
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

export default authRouter;
