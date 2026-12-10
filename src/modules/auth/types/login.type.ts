import type { LoginResponse } from '../dto/login-response.dto.js';

export type LoginResult = {
  response: LoginResponse;
  refreshToken: string;
  expiresAt: Date;
};
