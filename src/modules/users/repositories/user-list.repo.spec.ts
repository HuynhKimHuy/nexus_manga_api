import { DataSource } from 'typeorm';
import { User } from '../entities/user.entity.js';
import { UserProfile } from '../entities/user-profile.entity.js';
import { UserRepo } from './user.repo.js';

it('builds parameterized, escaped account search with stable newest-first pagination', async () => {
  const source = new DataSource({
    type: 'postgres',
    entities: [User, UserProfile],
  });
  // Build metadata without opening a database connection.
  await (
    source as unknown as { buildMetadatas(): Promise<void> }
  ).buildMetadatas();
  const repository = source.getRepository(User);
  const builder = repository.createQueryBuilder('user');
  vi.spyOn(repository, 'createQueryBuilder').mockReturnValue(builder);
  vi.spyOn(builder, 'getManyAndCount').mockResolvedValue([[], 0]);
  await new UserRepo(repository).list({
    page: 2,
    limit: 20,
    search: 'reader_%',
  });
  const [sql, params] = builder.getQueryAndParameters();
  expect(sql).toContain('ILIKE $1');
  expect(params).toEqual(['%reader\\_\\%%']);
  expect(sql).toContain('ORDER BY "user"."created_at" DESC, "user"."id" DESC');
  expect(sql).toContain('LIMIT 20 OFFSET 20');
  expect(sql).not.toContain('password_hash');
  expect(sql).not.toContain('JOIN');
});
