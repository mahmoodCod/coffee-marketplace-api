import { createHash } from 'node:crypto';

import { GuestIdentityUseCase } from '../guest-identity.use-case';

import { GuestIdentity } from '../../../entities/guest-identity.entity';

import type { GuestIdentityRepository } from '../../../repositories/guest-identity.repository';

describe('GuestIdentityUseCase', () => {
  let useCase: GuestIdentityUseCase;

  let guestIdentityRepository: {
    create: jest.Mock;
    findByTokenHash: jest.Mock;
    save: jest.Mock;
  };

  const ttlSeconds = 3600;
  const rawToken = 'A'.repeat(43);

  const hashToken = (token: string): string =>
    createHash('sha256').update(token).digest('hex');

  const createActiveIdentity = (token = rawToken): GuestIdentity => {
    const now = new Date();

    return GuestIdentity.create({
      id: 'guest-123',
      tokenHash: hashToken(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
    });
  };

  const createExpiredIdentity = (token = rawToken): GuestIdentity => {
    const now = Date.now();

    return GuestIdentity.create({
      id: 'guest-expired',
      tokenHash: hashToken(token),
      createdAt: new Date(now - 10_000),
      expiresAt: new Date(now - 1_000),
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();

    guestIdentityRepository = {
      create: jest.fn().mockResolvedValue(undefined),
      findByTokenHash: jest.fn().mockResolvedValue(createActiveIdentity()),
      save: jest.fn().mockResolvedValue(undefined),
    };

    useCase = new GuestIdentityUseCase(
      guestIdentityRepository as unknown as GuestIdentityRepository,
    );
  });

  describe('create', () => {
    it('should create a guest identity with a secure access token', async () => {
      // Generate a new guest identity and return its raw token only once.
      const result = await useCase.create(ttlSeconds);

      expect(result.guestIdentity).toBeInstanceOf(GuestIdentity);

      expect(result.rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      expect(result.guestIdentity.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );

      expect(result.guestIdentity.tokenHash).toBe(hashToken(result.rawToken));

      expect(result.guestIdentity.tokenHash).not.toBe(result.rawToken);
    });

    it('should persist only the token hash and never the raw token', async () => {
      // The repository must never receive the original access token.
      const result = await useCase.create(ttlSeconds);

      expect(guestIdentityRepository.create).toHaveBeenCalledTimes(1);

      const persistedIdentity = guestIdentityRepository.create.mock
        .calls[0][0] as GuestIdentity;

      expect(persistedIdentity).toBeInstanceOf(GuestIdentity);
      expect(persistedIdentity.tokenHash).toBe(hashToken(result.rawToken));
      expect(persistedIdentity.tokenHash).not.toBe(result.rawToken);

      expect(JSON.stringify(persistedIdentity)).not.toContain(result.rawToken);
    });

    it('should set the expiration time according to the provided TTL', async () => {
      const result = await useCase.create(ttlSeconds);

      const expirationDifference =
        result.guestIdentity.expiresAt.getTime() -
        result.guestIdentity.createdAt.getTime();

      expect(expirationDifference).toBe(ttlSeconds * 1000);
    });

    it('should create a guest identity with a valid creation date', async () => {
      const result = await useCase.create(ttlSeconds);

      expect(result.guestIdentity.createdAt).toBeInstanceOf(Date);
      expect(Number.isNaN(result.guestIdentity.createdAt.getTime())).toBe(
        false,
      );
    });

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'should reject an invalid TTL: %s',
      async (ttl) => {
        await expect(useCase.create(ttl)).rejects.toThrow(
          'TTL must be a positive safe integer.',
        );

        expect(guestIdentityRepository.create).not.toHaveBeenCalled();
      },
    );

    it('should propagate repository creation errors', async () => {
      guestIdentityRepository.create.mockRejectedValue(
        new Error('Database connection failed.'),
      );

      await expect(useCase.create(ttlSeconds)).rejects.toThrow(
        'Database connection failed.',
      );
    });
  });

  describe('getByToken', () => {
    it('should retrieve an active guest identity using its token hash', async () => {
      const identity = createActiveIdentity();

      guestIdentityRepository.findByTokenHash.mockResolvedValue(identity);

      // Hash the raw token before querying the repository.
      const result = await useCase.getByToken(rawToken);

      expect(result).toBe(identity);

      expect(guestIdentityRepository.findByTokenHash).toHaveBeenCalledWith(
        hashToken(rawToken),
      );

      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalledWith(
        rawToken,
      );
    });

    it('should reject a token that does not match the required format', async () => {
      await expect(useCase.getByToken('invalid-token')).rejects.toThrow(
        'A valid guest access token is required.',
      );

      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should reject an empty token', async () => {
      await expect(useCase.getByToken('')).rejects.toThrow(
        'A valid guest access token is required.',
      );

      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should reject a non-string token', async () => {
      await expect(
        useCase.getByToken(null as unknown as string),
      ).rejects.toThrow('A valid guest access token is required.');

      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should reject a token with an invalid character', async () => {
      const invalidToken = `${'A'.repeat(42)}!`;

      await expect(useCase.getByToken(invalidToken)).rejects.toThrow(
        'A valid guest access token is required.',
      );

      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should reject when the guest identity does not exist', async () => {
      guestIdentityRepository.findByTokenHash.mockResolvedValue(null);

      await expect(useCase.getByToken(rawToken)).rejects.toThrow(
        'Guest identity not found.',
      );
    });

    it('should reject an expired guest identity', async () => {
      // Expired identities must never be returned as valid guests.
      guestIdentityRepository.findByTokenHash.mockResolvedValue(
        createExpiredIdentity(),
      );

      await expect(useCase.getByToken(rawToken)).rejects.toThrow(
        'Guest identity has expired.',
      );
    });

    it('should propagate repository lookup errors', async () => {
      guestIdentityRepository.findByTokenHash.mockRejectedValue(
        new Error('Database connection failed.'),
      );

      await expect(useCase.getByToken(rawToken)).rejects.toThrow(
        'Database connection failed.',
      );
    });
  });

  describe('resolve', () => {
    it('should create a new identity when the token is undefined', async () => {
      // Missing tokens should result in a newly generated guest identity.
      const result = await useCase.resolve(undefined, ttlSeconds);

      expect(result.guestIdentity).toBeInstanceOf(GuestIdentity);
      expect(result.rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      expect(guestIdentityRepository.create).toHaveBeenCalledTimes(1);
      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should create a new identity when the token is empty', async () => {
      const result = await useCase.resolve('', ttlSeconds);

      expect(result.guestIdentity).toBeInstanceOf(GuestIdentity);
      expect(result.rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      expect(guestIdentityRepository.create).toHaveBeenCalledTimes(1);
      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should return the existing identity when a valid token is provided', async () => {
      const identity = createActiveIdentity();

      guestIdentityRepository.findByTokenHash.mockResolvedValue(identity);

      const result = await useCase.resolve(rawToken, ttlSeconds);

      expect(result.guestIdentity).toBe(identity);
      expect(result.rawToken).toBe(rawToken);

      expect(guestIdentityRepository.create).not.toHaveBeenCalled();
      expect(guestIdentityRepository.save).not.toHaveBeenCalled();

      expect(guestIdentityRepository.findByTokenHash).toHaveBeenCalledWith(
        hashToken(rawToken),
      );
    });

    it('should reject an invalid provided token instead of creating a new identity', async () => {
      await expect(
        useCase.resolve('invalid-token', ttlSeconds),
      ).rejects.toThrow('A valid guest access token is required.');

      expect(guestIdentityRepository.create).not.toHaveBeenCalled();
      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });

    it('should reject an invalid TTL before resolving the token', async () => {
      await expect(useCase.resolve(rawToken, 0)).rejects.toThrow(
        'TTL must be a positive safe integer.',
      );

      expect(guestIdentityRepository.create).not.toHaveBeenCalled();
      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('should extend the expiration time of an active guest identity', async () => {
      const identity = createActiveIdentity();

      guestIdentityRepository.findByTokenHash.mockResolvedValue(identity);

      const result = await useCase.refresh(rawToken, ttlSeconds);

      expect(result).toBe(identity);

      expect(guestIdentityRepository.findByTokenHash).toHaveBeenCalledWith(
        hashToken(rawToken),
      );

      expect(guestIdentityRepository.save).toHaveBeenCalledWith(identity);
    });

    it('should calculate the refreshed expiration time using the provided TTL', async () => {
      const identity = createActiveIdentity();

      guestIdentityRepository.findByTokenHash.mockResolvedValue(identity);

      const beforeRefresh = Date.now();

      await useCase.refresh(rawToken, ttlSeconds);

      const afterRefresh = Date.now();

      const expirationTime = identity.expiresAt.getTime();

      // Allow a small timing difference caused by test execution.
      expect(expirationTime).toBeGreaterThanOrEqual(
        beforeRefresh + ttlSeconds * 1000,
      );

      expect(expirationTime).toBeLessThanOrEqual(
        afterRefresh + ttlSeconds * 1000,
      );
    });

    it('should reject an invalid token before querying the repository', async () => {
      await expect(
        useCase.refresh('invalid-token', ttlSeconds),
      ).rejects.toThrow('A valid guest access token is required.');

      expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();

      expect(guestIdentityRepository.save).not.toHaveBeenCalled();
    });

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'should reject an invalid TTL: %s',
      async (ttl) => {
        await expect(useCase.refresh(rawToken, ttl)).rejects.toThrow(
          'TTL must be a positive safe integer.',
        );

        expect(guestIdentityRepository.findByTokenHash).not.toHaveBeenCalled();

        expect(guestIdentityRepository.save).not.toHaveBeenCalled();
      },
    );

    it('should reject when the guest identity does not exist', async () => {
      guestIdentityRepository.findByTokenHash.mockResolvedValue(null);

      await expect(useCase.refresh(rawToken, ttlSeconds)).rejects.toThrow(
        'Guest identity not found.',
      );

      expect(guestIdentityRepository.save).not.toHaveBeenCalled();
    });

    it('should reject refreshing an expired guest identity', async () => {
      // Expired guest identities cannot be reactivated through refresh.
      guestIdentityRepository.findByTokenHash.mockResolvedValue(
        createExpiredIdentity(),
      );

      await expect(useCase.refresh(rawToken, ttlSeconds)).rejects.toThrow(
        'Guest identity has expired.',
      );

      expect(guestIdentityRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate repository save errors', async () => {
      const identity = createActiveIdentity();

      guestIdentityRepository.findByTokenHash.mockResolvedValue(identity);
      guestIdentityRepository.save.mockRejectedValue(
        new Error('Database save failed.'),
      );

      await expect(useCase.refresh(rawToken, ttlSeconds)).rejects.toThrow(
        'Database save failed.',
      );
    });
  });
});
