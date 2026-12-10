import type { PageResponse } from '../dto/page-response.dto.js';
import type {} from 'multer';

export type PageImage = Pick<
  Express.Multer.File,
  'originalname' | 'mimetype' | 'buffer'
>;

export interface StoredPage extends PageResponse {
  objectKey: string;
}
