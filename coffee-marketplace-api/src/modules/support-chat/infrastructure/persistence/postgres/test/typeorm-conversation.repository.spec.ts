import { MoreThan, Repository, UpdateResult, DeleteResult } from 'typeorm';

import { Conversation } from '../../../../domain/entities/conversation.entity';
import { ConversationOwner } from '../../../../domain/models/conversation-owner.model';
import { ConversationOrmEntity } from '../conversation.orm-entity';
import { TypeOrmConversationRepository } from '../typeorm-conversation.repository';

describe('TypeOrmConversationRepository', () => {
  let repository: TypeOrmConversationRepository;

  let ormRepository: {
    insert: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };

  const createdAt = new Date('2026-12-01T10:00:00.000Z');
  const updatedAt = new Date('2026-12-01T11:00:00.000Z');
  const expiresAt = new Date('2026-12-02T10:00:00.000Z');

  const guestOwner: ConversationOwner = {
    type: 'guest',
    id: 'guest-identity-123',
  };

  const userOwner: ConversationOwner = {
    type: 'user',
    id: 'user-123',
  };

  const conversationId = '11111111-1111-4111-8111-111111111111';

  let conversation: Conversation;
  let ormEntity: ConversationOrmEntity;

  beforeEach(() => {
    // Create a valid domain aggregate for repository operations.
    conversation = Conversation.restore({
      id: conversationId,
      owner: guestOwner,
      status: 'active',
      createdAt,
      updatedAt,
      expiresAt,
    });

    // Simulate a persisted TypeORM conversation record.
    ormEntity = {
      id: conversationId,
      ownerType: 'guest',
      ownerId: guestOwner.id,
      status: 'active',
      createdAt,
      updatedAt,
      expiresAt,
    } as ConversationOrmEntity;

    // Mock TypeORM methods to isolate repository behavior.
    ormRepository = {
      insert: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };

    repository = new TypeOrmConversationRepository(
      ormRepository as unknown as Repository<ConversationOrmEntity>,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  describe('create', () => {
    it('should insert a mapped conversation record', async () => {
      await repository.create(conversation);

      expect(ormRepository.insert).toHaveBeenCalledTimes(1);

      const insertedEntity = ormRepository.insert.mock.calls[0][0];

      expect(insertedEntity).toBeInstanceOf(ConversationOrmEntity);
      expect(insertedEntity).toMatchObject({
        id: conversationId,
        ownerType: 'guest',
        ownerId: guestOwner.id,
        status: 'active',
        createdAt,
        updatedAt,
        expiresAt,
      });
    });

    it('should propagate database insertion errors', async () => {
      ormRepository.insert.mockRejectedValue(
        new Error('Database insertion failed'),
      );

      await expect(repository.create(conversation)).rejects.toThrow(
        'Database insertion failed',
      );
    });
  });

  describe('findById', () => {
    it('should return a restored domain conversation when found', async () => {
      ormRepository.findOne.mockResolvedValue(ormEntity);

      const result = await repository.findById(conversationId);

      expect(ormRepository.findOne).toHaveBeenCalledWith({
        where: { id: conversationId },
      });

      expect(result).toBeInstanceOf(Conversation);
      expect(result).toMatchObject({
        id: conversationId,
        owner: guestOwner,
        status: 'active',
        createdAt,
        updatedAt,
        expiresAt,
      });
    });

    it('should return null when the conversation does not exist', async () => {
      ormRepository.findOne.mockResolvedValue(null);

      const result = await repository.findById(conversationId);

      expect(result).toBeNull();
    });

    it('should throw when the conversation identifier is empty', async () => {
      await expect(repository.findById('   ')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(ormRepository.findOne).not.toHaveBeenCalled();
    });

    it('should trim the identifier before querying', async () => {
      ormRepository.findOne.mockResolvedValue(null);

      await repository.findById(`  ${conversationId}  `);

      expect(ormRepository.findOne).toHaveBeenCalledWith({
        where: { id: conversationId },
      });
    });

    it('should propagate database lookup errors', async () => {
      ormRepository.findOne.mockRejectedValue(
        new Error('Database lookup failed'),
      );

      await expect(repository.findById(conversationId)).rejects.toThrow(
        'Database lookup failed',
      );
    });
  });

  describe('save', () => {
    it('should update mutable conversation fields without changing creation date', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 1,
      } as UpdateResult);

      await repository.save(conversation);

      expect(ormRepository.update).toHaveBeenCalledWith(
        { id: conversationId },
        {
          ownerType: 'guest',
          ownerId: guestOwner.id,
          status: 'active',
          updatedAt,
          expiresAt,
        },
      );
    });

    it('should throw when the conversation cannot be updated', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 0,
      } as UpdateResult);

      await expect(repository.save(conversation)).rejects.toThrow(
        'Conversation not found or could not be updated.',
      );
    });

    it('should throw when multiple records are affected', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 2,
      } as UpdateResult);

      await expect(repository.save(conversation)).rejects.toThrow(
        'Conversation not found or could not be updated.',
      );
    });

    it('should propagate database update errors', async () => {
      ormRepository.update.mockRejectedValue(
        new Error('Database update failed'),
      );

      await expect(repository.save(conversation)).rejects.toThrow(
        'Database update failed',
      );
    });
  });

  describe('transferOwnership', () => {
    it('should transfer ownership using the expected current owner', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 1,
      } as UpdateResult);

      conversation.transferOwnership(userOwner);

      const expectedOwner = guestOwner;

      await repository.transferOwnership(conversation, expectedOwner);

      expect(ormRepository.update).toHaveBeenCalledTimes(1);

      const [criteria, updateValues] = ormRepository.update.mock.calls[0];

      expect(criteria).toMatchObject({
        id: conversationId,
        ownerType: expectedOwner.type,
        ownerId: expectedOwner.id,
        status: 'active',
      });

      expect(criteria.expiresAt).toEqual(MoreThan(expect.any(Date)));

      expect(updateValues).toMatchObject({
        ownerType: 'user',
        ownerId: userOwner.id,
      });

      expect(updateValues.updatedAt).toBeInstanceOf(Date);
    });

    it('should throw when ownership transfer affects no record', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 0,
      } as UpdateResult);

      conversation.transferOwnership(userOwner);

      await expect(
        repository.transferOwnership(conversation, guestOwner),
      ).rejects.toThrow(
        'Conversation ownership transfer failed. The conversation may have changed or expired.',
      );
    });

    it('should throw when ownership transfer affects multiple records', async () => {
      ormRepository.update.mockResolvedValue({
        affected: 2,
      } as UpdateResult);

      conversation.transferOwnership(userOwner);

      await expect(
        repository.transferOwnership(conversation, guestOwner),
      ).rejects.toThrow(
        'Conversation ownership transfer failed. The conversation may have changed or expired.',
      );
    });

    it('should propagate database ownership transfer errors', async () => {
      ormRepository.update.mockRejectedValue(
        new Error('Ownership transfer failed'),
      );

      conversation.transferOwnership(userOwner);

      await expect(
        repository.transferOwnership(conversation, guestOwner),
      ).rejects.toThrow('Ownership transfer failed');
    });
  });

  describe('delete', () => {
    it('should delete a conversation by its identifier', async () => {
      ormRepository.delete.mockResolvedValue({
        affected: 1,
      } as DeleteResult);

      await repository.delete(conversationId);

      expect(ormRepository.delete).toHaveBeenCalledWith({
        id: conversationId,
      });
    });

    it('should trim the identifier before deletion', async () => {
      ormRepository.delete.mockResolvedValue({
        affected: 1,
      } as DeleteResult);

      await repository.delete(`  ${conversationId}  `);

      expect(ormRepository.delete).toHaveBeenCalledWith({
        id: conversationId,
      });
    });

    it('should throw when the conversation identifier is empty', async () => {
      await expect(repository.delete('   ')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(ormRepository.delete).not.toHaveBeenCalled();
    });

    it('should throw when no conversation is deleted', async () => {
      ormRepository.delete.mockResolvedValue({
        affected: 0,
      } as DeleteResult);

      await expect(repository.delete(conversationId)).rejects.toThrow(
        'Conversation not found or could not be deleted.',
      );
    });

    it('should throw when multiple conversations are deleted', async () => {
      ormRepository.delete.mockResolvedValue({
        affected: 2,
      } as DeleteResult);

      await expect(repository.delete(conversationId)).rejects.toThrow(
        'Conversation not found or could not be deleted.',
      );
    });

    it('should propagate database deletion errors', async () => {
      ormRepository.delete.mockRejectedValue(
        new Error('Database deletion failed'),
      );

      await expect(repository.delete(conversationId)).rejects.toThrow(
        'Database deletion failed',
      );
    });
  });
});
