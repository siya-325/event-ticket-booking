import type { Response } from 'express';

export interface ValidationErrorDetail {
  field: string;
  message: string;
}

/**
 * Operational application error mapped by centralized Express error middleware.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ValidationErrorDetail[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: ValidationErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Sends a standardized JSON success envelope.
 */
export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  message: string,
  data: T,
): void {
  res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}
