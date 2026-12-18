import {
  DataSource,
  QueryFailedError,
  type EntityManager,
  type QueryRunner,
} from 'typeorm';
import { vi } from 'vitest';
import { makeUser } from '../../../../test/fixtures/user.js';
import { UserRepo } from '../repositories/user.repo.js';
import { toUserResponse } from '../mappers/user-response.mapper.js';
import { PasswordHashService } from './password-hash.service.js';
import { UserService } from './user.service.js';

const user = makeUser();
const credentials = {
  email: 'user@example.com',
  password: '  PasswordABC123  ',
};
const users = {
  list: vi.fn<UserRepo['list']>(),
  create: vi.fn<UserRepo['create']>(),
  findById: vi.fn<UserRepo['findById']>(),
  findByEmail: vi.fn<UserRepo['findByEmail']>(),
  findByGoogleSub: vi.fn<UserRepo['findByGoogleSub']>(),
  findByEmailWithPassword: vi.fn<UserRepo['findByEmailWithPassword']>(),
};
const passwords = { hash: vi.fn<PasswordHashService['hash']>() };
const database = new DataSource({ type: 'postgres' });
const manager = {} as EntityManager;
const runner = {
  manager,
  isReleased: false,
  startTransaction: vi.fn(),
  commitTransaction: vi.fn(),
  rollbackTransaction: vi.fn(),
  release: vi.fn(),
};
const service = new UserService(
  users as unknown as UserRepo,
  database,
  passwords as unknown as PasswordHashService,
);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(database, 'createQueryRunner').mockReturnValue(
    runner as unknown as QueryRunner,
  );
  users.findByEmail.mockResolvedValue(null);
  users.create.mockResolvedValue(user);
  passwords.hash.mockResolvedValue('encoded-hash');
});

describe('UserService', () => {
  it('returns pagination metadata and safe account fields without requiring a profile', async () => {
    users.list.mockResolvedValueOnce([[user], 21]);
    const result = await service.list({ page: 2, limit: 20 });
    expect(result.meta).toEqual({
      page: 2,
      limit: 20,
      total: 21,
      totalPages: 2,
    });
    expect(result.data).toEqual([toUserResponse(user)]);
    expect(result.data[0]).not.toHaveProperty('passwordHash');
    expect(result.data[0]).not.toHaveProperty('googleSub');
    users.list.mockResolvedValueOnce([[], 0]);
    expect(await service.list({ page: 1, limit: 20 })).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('registers only the account, hashing the original password and returning UserResponse', async () => {
    const result = await service.register(credentials);
    expect(users.findByEmail).toHaveBeenCalledWith(user.email);
    expect(passwords.hash).toHaveBeenCalledWith(credentials.password);
    expect(users.create).toHaveBeenCalledWith(
      { email: user.email, passwordHash: 'encoded-hash' },
      manager,
    );
    expect(result).toEqual(toUserResponse(user));
    expect(result).not.toHaveProperty('profile');
    expect(result).not.toHaveProperty('passwordHash');
    expect(runner.commitTransaction).toHaveBeenCalledOnce();
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it('rejects duplicate email before hashing or starting a transaction', async () => {
    users.findByEmail.mockResolvedValueOnce(user);
    await expect(service.register(credentials)).rejects.toMatchObject({
      code: 'USER_EMAIL_ALREADY_EXISTS',
      status: 409,
    });
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(runner.startTransaction).not.toHaveBeenCalled();
  });

  it.each(['lookup', 'hash'] as const)(
    'propagates %s failures before writing',
    async (operation) => {
      const error = new Error('Operation failed');
      if (operation === 'lookup')
        users.findByEmail.mockRejectedValueOnce(error);
      else passwords.hash.mockRejectedValueOnce(error);
      await expect(service.register(credentials)).rejects.toBe(error);
      expect(users.create).not.toHaveBeenCalled();
      expect(runner.startTransaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['23505', 'tbl_users_email_key', 'USER_EMAIL_ALREADY_EXISTS'],
    ['23505', 'another_constraint', undefined],
    ['08006', undefined, undefined],
  ])(
    'rolls back a failed insert %s on %s',
    async (code, constraint, businessCode) => {
      const error = new QueryFailedError(
        'SQL',
        [],
        Object.assign(new Error('DB error'), { code, constraint }),
      );
      users.create.mockRejectedValueOnce(error);
      const result = service.register(credentials);
      if (businessCode)
        await expect(result).rejects.toMatchObject({
          code: businessCode,
          status: 409,
          cause: error,
        });
      else await expect(result).rejects.toBe(error);
      expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
      expect(runner.commitTransaction).not.toHaveBeenCalled();
      expect(runner.release).toHaveBeenCalledOnce();
    },
  );

  it('rolls back and releases on commit failure', async () => {
    const error = new Error('Commit failed');
    runner.commitTransaction.mockRejectedValueOnce(error);
    await expect(service.register(credentials)).rejects.toBe(error);
    expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it('returns an account VO by ID and reports missing users', async () => {
    users.findById.mockResolvedValueOnce(user).mockResolvedValueOnce(null);
    await expect(service.findById(user.id)).resolves.toEqual(
      toUserResponse(user),
    );
    await expect(service.findById(user.id)).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      status: 404,
    });
  });

  it('normalizes email lookups and keeps credential access explicit', async () => {
    users.findByEmail.mockResolvedValueOnce(user);
    users.findByEmailWithPassword.mockResolvedValueOnce(user);
    await expect(service.findByEmail(' User@Example.com ')).resolves.toEqual(
      toUserResponse(user),
    );
    await expect(
      service.findByEmailWithPassword(' User@Example.com '),
    ).resolves.toBe(user);
    expect(users.findByEmailWithPassword).toHaveBeenCalledWith(user.email);
  });

  it('preserves Google subject casing and returns null for unknown identities', async () => {
    users.findByGoogleSub
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce(null);
    await expect(service.findByGoogleSub('GoogleSubjectABC')).resolves.toEqual(
      toUserResponse(user),
    );
    expect(users.findByGoogleSub).toHaveBeenCalledWith('GoogleSubjectABC');
    await expect(service.findByGoogleSub('missing')).resolves.toBeNull();
    await expect(service.findByEmail(user.email)).resolves.toBeNull();
  });
});
