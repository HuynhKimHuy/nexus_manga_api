import type { AccessTokenResponse } from '../dto/access-token-response.dto.js';

export type RefreshResult = {
  response: AccessTokenResponse;
  refreshToken: string;
  expiresAt: Date;
};
