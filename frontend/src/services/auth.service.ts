import { apiClient } from '@/services/api';
import type { ApiSuccessResponse } from '@/types/api';
import type {
  AuthResponseData,
  CurrentUserResponseData,
  LoginInput,
  RegisterInput,
} from '@/types/auth';

export async function loginRequest(
  payload: LoginInput,
  signal?: AbortSignal,
): Promise<AuthResponseData> {
  const response = await apiClient.post<ApiSuccessResponse<AuthResponseData>>(
    '/auth/login',
    payload,
    { signal },
  );
  return response.data.data;
}

export async function registerRequest(
  payload: RegisterInput,
  signal?: AbortSignal,
): Promise<AuthResponseData> {
  const response = await apiClient.post<ApiSuccessResponse<AuthResponseData>>(
    '/auth/register',
    payload,
    { signal },
  );
  return response.data.data;
}

export async function getCurrentUserRequest(
  signal?: AbortSignal,
): Promise<CurrentUserResponseData> {
  const response = await apiClient.get<
    ApiSuccessResponse<CurrentUserResponseData>
  >('/auth/me', { signal });
  return response.data.data;
}
