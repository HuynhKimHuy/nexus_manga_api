import type { INestApplication } from '@nestjs/common';
import { TokenService } from '../../src/modules/auth/service/token.service.js';

export async function testAuthorization(app: INestApplication, userId: string) {
  const token = await app.get(TokenService).signAccessToken(userId);
  return `Bearer ${token}`;
}
