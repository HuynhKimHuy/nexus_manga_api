import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { UserProfile } from './user-profile.entity.js';

import { UserRole, UserStatus } from '../enums/user.enum.js';

export { UserRole, UserStatus } from '../enums/user.enum.js';

@Entity('tbl_users')
@Check('chk_users_email_not_empty', '"email" <> \'\'')
@Check('chk_users_email_normalized', '"email" = LOWER(BTRIM("email"))')
@Check('chk_users_role', `"role" IN ('USER', 'ADMIN')`)
@Check('chk_users_status', `"status" IN ('ACTIVE', 'BANNED')`)
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Column({
    name: 'password_hash',
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  passwordHash: string | null;

  @Column({
    name: 'google_sub',
    type: 'varchar',
    length: 255,
    unique: true,
    nullable: true,
  })
  googleSub: string | null;

  @Column({ type: 'varchar', length: 20, default: UserRole.USER })
  role: UserRole;

  @Column({ type: 'varchar', length: 20, default: UserStatus.ACTIVE })
  status: UserStatus;

  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt: Date | null;

  @OneToOne(() => UserProfile, (profile) => profile.user)
  profile: Relation<UserProfile> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
