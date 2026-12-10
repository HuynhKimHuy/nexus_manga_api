import type { INestApplication } from '@nestjs/common';
import { SessionService } from '../../src/modules/auth/service/session.service.js';
import { TokenService } from '../../src/modules/auth/service/token.service.js';

export async function testAuthorization(app: INestApplication, userId: string) {
  const session = await app.get(SessionService).createSession(userId);
  const token = await app
    .get(TokenService)
    .signAccessToken(userId, session.sessionId);
  return `Bearer ${token}`;
}
