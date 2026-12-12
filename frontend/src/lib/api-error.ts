import axios from 'axios';
import type { ApiErrorResponse, ValidationErrorDetail } from '@/types/api';

export type NormalizedApiErrorKind =
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'server'
  | 'network'
  | 'cancelled'
  | 'unknown';

export interface NormalizedApiError {
  kind: NormalizedApiErrorKind;
  status: number | null;
  code: string;
  message: string;
  details: ValidationErrorDetail[];
  fieldErrors: Record<string, string>;
  isRetryable: boolean;
}

function isApiErrorResponse(data: unknown): data is ApiErrorResponse {
  if (typeof data !== 'object' || data === null) {
    return false;
  }

  const candidate = data as Record<string, unknown>;
  if (
    candidate.success !== false ||
    typeof candidate.error !== 'object' ||
    candidate.error === null
  ) {
    return false;
  }

  const err = candidate.error as Record<string, unknown>;
  return typeof err.code === 'string' && typeof err.message === 'string';
}

function extractDetails(rawDetails: unknown): ValidationErrorDetail[] {
  if (!Array.isArray(rawDetails)) {
    return [];
  }

  return rawDetails.filter(
    (item): item is ValidationErrorDetail =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>).field === 'string' &&
      typeof (item as Record<string, unknown>).message === 'string',
  );
}

function buildFieldErrors(
  details: ValidationErrorDetail[],
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const detail of details) {
    if (!fieldErrors[detail.field]) {
      fieldErrors[detail.field] = detail.message;
    }
  }
  return fieldErrors;
}

function mapStatusToKind(status: number): NormalizedApiErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 400 || status === 422) return 'validation';
  if (status >= 500) return 'server';
  return 'unknown';
}

export function isNormalizedApiError(
  value: unknown,
): value is NormalizedApiError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.kind === 'string' &&
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    Array.isArray(candidate.details)
  );
}

/**
 * Normalizes Axios, backend API, network, and cancellation errors into a safe UI-friendly shape.
 */
export function normalizeApiError(error: unknown): NormalizedApiError {
  if (isNormalizedApiError(error)) {
    return error;
  }

  if (axios.isCancel(error)) {
    return {
      kind: 'cancelled',
      status: null,
      code: 'REQUEST_CANCELLED',
      message: 'The request was cancelled.',
      details: [],
      fieldErrors: {},
      isRetryable: false,
    };
  }

  if (axios.isAxiosError(error)) {
    if (error.response) {
      const { status, data } = error.response;
      const kind = mapStatusToKind(status);

      if (isApiErrorResponse(data)) {
        const details = extractDetails(data.error.details);
        return {
          kind,
          status,
          code: data.error.code,
          message: data.error.message,
          details,
          fieldErrors: buildFieldErrors(details),
          isRetryable: status >= 500,
        };
      }

      return {
        kind,
        status,
        code: status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'HTTP_ERROR',
        message:
          status >= 500
            ? 'The server encountered an unexpected error. Please try again.'
            : 'The request could not be completed. Please try again.',
        details: [],
        fieldErrors: {},
        isRetryable: status >= 500,
      };
    }

    const isTimeout = error.code === 'ECONNABORTED';
    return {
      kind: 'network',
      status: null,
      code: isTimeout ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      message: isTimeout
        ? 'The request timed out. Please check your connection and try again.'
        : 'Unable to reach the Evently server. Please check your connection and try again.',
      details: [],
      fieldErrors: {},
      isRetryable: true,
    };
  }

  return {
    kind: 'unknown',
    status: null,
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred. Please try again.',
    details: [],
    fieldErrors: {},
    isRetryable: false,
  };
}
