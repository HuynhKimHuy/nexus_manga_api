import { COMIC_TYPES } from '../types/comic-type.js';
import { createMangaSchema } from './create-manga.dto.js';
import { updateMangaSchema } from './update-manga.dto.js';
import { paginationQuerySchema } from './pagination-query.dto.js';

describe('Comic type contracts', () => {
  it.each(COMIC_TYPES)(
    'accepts %s in create, update and list filters',
    (comicType) => {
      expect(
        createMangaSchema.parse({ title: 'Test', slug: 'test', comicType })
          .comicType,
      ).toBe(comicType);
      expect(updateMangaSchema.parse({ comicType })).toEqual({ comicType });
      expect(paginationQuerySchema.parse({ comicType }).comicType).toBe(
        comicType,
      );
    },
  );

  it.each(['webtoon', 'MANHWA', '', null, 1, ['manga']])(
    'rejects invalid comicType %j',
    (comicType) => {
      expect(
        createMangaSchema.safeParse({ title: 'Test', slug: 'test', comicType })
          .success,
      ).toBe(false);
      expect(updateMangaSchema.safeParse({ comicType }).success).toBe(false);
      expect(paginationQuerySchema.safeParse({ comicType }).success).toBe(
        false,
      );
    },
  );

  it('keeps omitted comicType absent so updates preserve existing classification', () => {
    expect(updateMangaSchema.parse({ title: 'Updated' })).not.toHaveProperty(
      'comicType',
    );
    expect(
      createMangaSchema.parse({ title: 'Test', slug: 'test' }),
    ).not.toHaveProperty('comicType');
  });
});
