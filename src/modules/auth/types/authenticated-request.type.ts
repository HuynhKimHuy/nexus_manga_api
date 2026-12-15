import type { Request } from 'express';
import type { AccessTokenClaimsDto } from '../dto/access-token-claims.dto.js';

export type AuthenticatedRequest = Request & {
  user?: AccessTokenClaimsDto;
  canReadDrafts?: boolean;
};
