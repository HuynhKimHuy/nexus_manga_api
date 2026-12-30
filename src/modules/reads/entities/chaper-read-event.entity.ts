import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Chapters } from '../../chapters/entities/chapters.entity.js';

@Entity('tbl_chapter_read_events')
@Index('idx_chapter_read_events_reader_latest', [
  'chapterId',
  'readerKey',
  'createdAt',
])
export class ChapterReadEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'chapter_id', type: 'uuid' })
  chapterId: string;

  @ManyToOne(() => Chapters, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'chapter_id', referencedColumnName: 'id' })
  chapter: Chapters;

  @Column({ name: 'reader_key', type: 'varchar', length: 64 })
  readerKey: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
