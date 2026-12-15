export const COMIC_TYPES = [
  'manga',
  'manhwa',
  'manhua',
  'comic',
  'vietnamese',
  'other',
  'unknown',
] as const;

export type ComicType = (typeof COMIC_TYPES)[number];

export const COMIC_TYPE_LABELS: Record<ComicType, string> = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  comic: 'Comic phương Tây',
  vietnamese: 'Truyện Việt',
  other: 'Khác',
  unknown: 'Chưa phân loại',
};
