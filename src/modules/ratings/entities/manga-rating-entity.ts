import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { Mangas } from '../../mangas/entities/mangas.entity.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('tbl_manga_ratings')
@Check('chk_manga_ratings_score', '"score" BETWEEN 1 AND 5')
export class MangaRatingEntity {
  @PrimaryColumn({
    name: 'manga_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_manga_ratings',
  })
  mangaId: string;

  @PrimaryColumn({
    name: 'user_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_manga_ratings',
  })
  userId: string;

  @ManyToOne(() => Mangas, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'manga_id', referencedColumnName: 'id' })
  manga: Relation<Mangas>;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
  user: Relation<User>;

  @Column({ type: 'smallint' })
  score: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
  
}
