import type {} from 'multer';

export type PageImage = Pick<
  Express.Multer.File,
  'originalname' | 'mimetype' | 'buffer'
>;

export interface PageResponse {
  id: string;
  pageNumber: number;
  url: string;
  contentType: string;
  sizeBytes: number;
}

export interface StoredPage extends PageResponse {
  objectKey: string;
}
