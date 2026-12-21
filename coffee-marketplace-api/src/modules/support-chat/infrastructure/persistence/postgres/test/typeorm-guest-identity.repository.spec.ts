import { Repository, UpdateResult } from 'typeorm';

import { GuestIdentity } from '../../../../domain/entities/guest-identity.entity';
import { GuestIdentityOrmEntity } from '../guest-identity.orm-entity';
import { TypeOrmGuestIdentityRepository } from '../typeorm-guest-identity.repository';

describe('TypeOrmGuestIdentityRepository', () => {
  let repository: TypeOrmGuestIdentityRepository;

  let ormRepository: {
    insert: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };

  const guestIdentityData = {
    id: 'guest-identity-123',
    tokenHash: 'hashed-token-value',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    expiresAt: new Date('2026-12-02T10:00:00.000Z'),
  };

  let guestIdentity: GuestIdentity;
  let ormEntity: GuestIdentityOrmEntity;

  beforeEach(() => {
    // Create a valid domain entity for repository operations.
    guestIdentity = GuestIdentity.create(guestIdentityData);

    // Simulate a persisted TypeORM entity.
    ormEntity = {
      ...guestIdentityData,
    } as GuestIdentityOrmEntity;

    // Mock TypeORM methods to isolate repository behavior.
    ormRepository = {
      insert: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };

    repository = new TypeOrmGuestIdentityRepository(
      ormRepository as unknown as Repository<GuestIdentityOrmEntity>,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    it('should insert a guest identity record', async () => {
      await repository.create(guestIdentity);

      expect(ormRepository.insert).toHaveBeenCalledWith({
        id: guestIdentityData.id,
        tokenHash: guestIdentityData.tokenHash,
        createdAt: guestIdentityData.createdAt,
        expiresAt: guestIdentityData.expiresAt,
      });
    });

    it('should propagate database insertion errors', async () => {
      ormRepository.insert.mockRejectedValue(
        new Error('Database insertion failed'),
      );

      await expect(repository.create(guestIdentity)).rejects.toThrow(
        'Database insertion failed',
      );
    });
  });

  describe('findById', () => {
    it('should return a domain entity when the record exists', async () => {
      ormRepository.findOne.mockResolvedValue(ormEntity);

      const result = await repository.findById(guestIdentityData.id);

      expect(ormRepository.findOne).toHaveBeenCalledWith({
        where: { id: guestIdentityData.id },
      });

      expect(result).toBeInstanceOf(GuestIdentity);
      expect(result).toMatchObject(guestIdentityData);
    });

    it('should return null when the record does not exist', async () => {
      ormRepository.findOne.mockResolvedValue(null);

      const result = await repository.findById(guestIdentityData.id);

      expect(result).toBeNull();
    });

    it('should return null for an empty identifier', async () => {
      const result = await repository.findById('   ');

      expect(result).toBeNull();
      expect(ormRepository.findOne).not.toHaveBeenCalled();
    });

    it('should trim the identifier before querying', async () => {
      ormRepository.findOne.mockResolvedValue(null);

      await repository.findById('  guest-identity-123  ');

      expect(ormRepository.findOne).toHaveBeenCalledWith({
        where: { id: guestIdentityData.id },
      });
    });

    it('should propagate database lookup errors', async () => {
      ormRepository.findOne.mockRejectedValue(
        new Error('Database lookup failed'),
      );

      await expect(repository.findById(guestIdentityData.id)).rejects.toThrow(
        'Database lookup failed',
      );
    });
  });

  describe('findByTokenHash', () => {
    it('should find a guest identity using its token hash', async () => {
      ormRepository.findOne.mockResolvedValue(ormEntity);

      const result = await repository.findByTokenHash(
        guestIdentityData.tokenHash,
      );

      expect(ormRepository.findOne).toHaveBeenCalledWith({
        where: { tokenHash: guestIdentityData.tokenHash },
      });

      expect(result).toBeInstanceOf(GuestIdentity);
      expect(result).toMatchObject(guestIdentityData);
    });

    it('should return null when the token hash does not exist', async () => {
      ormRepository.findOne.mockResolvedValue(null);

      const result = await repository.findByTokenHash('unknown-hash');

      expect(result).toBeNull();
    });

    it('should return null for an empty token hash', async () => {
      const result = await repository.findByTokenHash('   ');

      expect(result).toBeNull();
      expect(ormRepository.findOne).not.toHaveBeenCalled();
    });

    it('should trim the token hash before querying', async () => {
      ormRepository.findOne.mockResolvedValue(null);

      await repository.findByTokenHash('  hashed-token-value  ');

      expect(ormRepository.findOne).toHaveBeenCalledWith({
        where: { tokenHash: guestIdentityData.tokenHash },
      });
    });

    it('should propagate database lookup errors', async () => {
      ormRepository.findOne.mockRejectedValue(new Error('Token lookup failed'));

      await expect(
        repository.findByTokenHash(guestIdentityData.tokenHash),
      ).rejects.toThrow('Token lookup failed');
    });
  });

  describe('save', () => {
    it('should update the expiration timestamp', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 1,
      } as UpdateResult);

      await repository.save(guestIdentity);

      expect(ormRepository.update).toHaveBeenCalledWith(
        { id: guestIdentityData.id },
        { expiresAt: guestIdentityData.expiresAt },
      );
    });

    it('should throw when the guest identity does not exist', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 0,
      } as UpdateResult);

      await expect(repository.save(guestIdentity)).rejects.toThrow(
        `Guest identity "${guestIdentityData.id}" could not be updated.`,
      );
    });

    it('should throw when the update affects multiple records', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 2,
      } as UpdateResult);

      await expect(repository.save(guestIdentity)).rejects.toThrow(
        `Guest identity "${guestIdentityData.id}" could not be updated.`,
      );
    });

    it('should propagate database update errors', async () => {
      ormRepository.update.mockRejectedValue(
        new Error('Database update failed'),
      );

      await expect(repository.save(guestIdentity)).rejects.toThrow(
        'Database update failed',
      );
    });
  });

  describe('delete', () => {
    it('should delete a guest identity by its identifier', async () => {
      ormRepository.delete.mockResolvedValue({ affected: 1 });

      await repository.delete(guestIdentityData.id);

      expect(ormRepository.delete).toHaveBeenCalledWith({
        id: guestIdentityData.id,
      });
    });

    it('should trim the identifier before deletion', async () => {
      ormRepository.delete.mockResolvedValue({ affected: 1 });

      await repository.delete('  guest-identity-123  ');

      expect(ormRepository.delete).toHaveBeenCalledWith({
        id: guestIdentityData.id,
      });
    });

    it('should skip deletion for an empty identifier', async () => {
      await repository.delete('   ');

      expect(ormRepository.delete).not.toHaveBeenCalled();
    });

    it('should propagate database deletion errors', async () => {
      ormRepository.delete.mockRejectedValue(
        new Error('Database deletion failed'),
      );

      await expect(repository.delete(guestIdentityData.id)).rejects.toThrow(
        'Database deletion failed',
      );
    });
  });
});
