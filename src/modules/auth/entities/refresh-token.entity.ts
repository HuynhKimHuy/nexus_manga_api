import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { UserSession } from './user-session.entity.js';

@Entity('tbl_refresh_tokens')
@Index('idx_refresh_tokens_session_id', ['sessionId'])
@Index('uq_refresh_tokens_unused_per_session', ['sessionId'], {
  unique: true,
  where: '"used_at" IS NULL',
})
@Check(
  'chk_refresh_tokens_expires_after_created',
  '"expires_at" > "created_at"',
)
export class RefreshToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => UserSession, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'session_id',
    referencedColumnName: 'id',
    foreignKeyConstraintName: 'fk_refresh_tokens_session',
  })
  session: Relation<UserSession>;

  @Column({ name: 'token_hash', type: 'varchar', length: 64, unique: true })
  tokenHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
