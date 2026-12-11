import type { Request, Response } from 'express';
import { loginUser, registerUser } from '../services/auth.service';
import { sendSuccess } from '../utils/app-error';
import type { LoginInput, RegisterInput } from '../validators/auth.validator';

export async function register(req: Request, res: Response): Promise<void> {
  const result = await registerUser(req.body as RegisterInput);
  sendSuccess(res, 201, 'User registered successfully.', result);
}

export async function login(req: Request, res: Response): Promise<void> {
  const result = await loginUser(req.body as LoginInput);
  sendSuccess(res, 200, 'Login successful.', result);
}
