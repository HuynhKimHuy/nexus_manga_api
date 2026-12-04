import { z } from 'zod';
import type { User } from '../entities/user.entity.js';
import { UserRole, UserStatus } from '../enums/user.enum.js';

export const userVoSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  role: z.enum(UserRole),
  status: z.enum(UserStatus),
  emailVerifiedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class UserVo implements z.infer<typeof userVoSchema> {
  readonly id: string;
  readonly email: string;
  readonly role: UserRole;
  readonly status: UserStatus;
  readonly emailVerifiedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;

  constructor(user: User) {
    this.id = user.id;
    this.email = user.email;
    this.role = user.role;
    this.status = user.status;
    this.emailVerifiedAt = user.emailVerifiedAt?.toISOString() ?? null;
    this.createdAt = user.createdAt.toISOString();
    this.updatedAt = user.updatedAt.toISOString();
  }
}
