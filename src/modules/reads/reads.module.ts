import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChapterReadEventEntity } from './entities/chaper-read-event.entity.js';
import { ChapterReadEventRepo } from './repositories/chapter-read-envent.js';
import { ChapterReadEventService } from './service/chapter-read-event.service.js';
import { ChapterReadEventController } from './controllers/chapter-read-event.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([ChapterReadEventEntity])],
  providers: [ChapterReadEventRepo, ChapterReadEventService],
  controllers: [ChapterReadEventController],
  exports: [ChapterReadEventService],
})
export class ReadsModule {}
