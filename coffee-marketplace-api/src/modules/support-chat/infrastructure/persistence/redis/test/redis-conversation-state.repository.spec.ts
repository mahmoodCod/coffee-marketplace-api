import { RedisConversationStateRepository } from '../redis-conversation-state.repository';
import { RedisService } from '../../../../../../redis/redis.service';
import type { ConversationState } from '../../../../domain/models/conversation-state.model';

describe('RedisConversationStateRepository', () => {
  let repository: RedisConversationStateRepository;

  let redisService: {
    set: jest.Mock;
    get: jest.Mock;
    del: jest.Mock;
  };

  const conversationId = 'conversation-123';
  const activeProductReference = 'prod_1234567890abcdef1234567890abcdef';
  const updatedAt = new Date('2026-12-21T10:00:00.000Z');

  const state: ConversationState = {
    conversationId,
    activeProductReference,
    updatedAt,
  };

  const expectedKey = `support-chat:state:{${conversationId}}`;

  beforeEach(() => {
    // Reset Redis mocks before each test to keep test cases independent.
    redisService = {
      set: jest.fn().mockResolvedValue(undefined),
      get: jest.fn().mockResolvedValue(null),
      del: jest.fn().mockResolvedValue(undefined),
    };

    repository = new RedisConversationStateRepository(
      redisService as unknown as RedisService,
    );
  });

  describe('save', () => {
    it('should save the conversation state in Redis', async () => {
      await repository.save(state);

      // Verify that the state is serialized before being persisted.
      expect(redisService.set).toHaveBeenCalledWith(
        expectedKey,
        JSON.stringify(state),
        24 * 60 * 60,
      );
    });

    it('should save a state with a null active product reference', async () => {
      const stateWithoutProduct: ConversationState = {
        ...state,
        activeProductReference: null,
      };

      await repository.save(stateWithoutProduct);

      expect(redisService.set).toHaveBeenCalledWith(
        expectedKey,
        JSON.stringify(stateWithoutProduct),
        24 * 60 * 60,
      );
    });

    it('should reject an empty conversation ID', async () => {
      const invalidState = {
        ...state,
        conversationId: '',
      } as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      const invalidState = {
        ...state,
        conversationId: '   ',
      } as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should reject an empty active product reference', async () => {
      const invalidState = {
        ...state,
        activeProductReference: '',
      } as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'Active product reference must be null or non-empty.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only active product reference', async () => {
      const invalidState = {
        ...state,
        activeProductReference: '   ',
      } as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'Active product reference must be null or non-empty.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should reject a non-string active product reference', async () => {
      const invalidState = {
        ...state,
        activeProductReference: 123,
      } as unknown as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'Active product reference must be null or non-empty.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should reject an invalid update timestamp', async () => {
      const invalidState = {
        ...state,
        updatedAt: new Date('invalid-date'),
      } as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'State update timestamp must be a valid date.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should reject a non-Date update timestamp', async () => {
      const invalidState = {
        ...state,
        updatedAt: '2026-12-21T10:00:00.000Z',
      } as unknown as ConversationState;

      await expect(repository.save(invalidState)).rejects.toThrow(
        'State update timestamp must be a valid date.',
      );

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('should propagate Redis errors when saving state', async () => {
      redisService.set.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(repository.save(state)).rejects.toThrow(
        'Redis connection failed',
      );
    });
  });

  describe('findByConversationId', () => {
    it('should return the restored conversation state', async () => {
      redisService.get.mockResolvedValueOnce(JSON.stringify(state));

      const result = await repository.findByConversationId(conversationId);

      expect(redisService.get).toHaveBeenCalledWith(expectedKey);
      expect(result).toEqual(state);

      // JSON serialization converts Date instances into strings.
      expect(result?.updatedAt).toBeInstanceOf(Date);
      expect(result?.updatedAt.toISOString()).toBe(updatedAt.toISOString());
    });

    it('should return null when the conversation state does not exist', async () => {
      redisService.get.mockResolvedValueOnce(null);

      const result = await repository.findByConversationId(conversationId);

      expect(result).toBeNull();
      expect(redisService.get).toHaveBeenCalledWith(expectedKey);
    });

    it('should return null when Redis returns an empty value', async () => {
      redisService.get.mockResolvedValueOnce('');

      const result = await repository.findByConversationId(conversationId);

      expect(result).toBeNull();
    });

    it('should restore a state with a null active product reference', async () => {
      const stateWithoutProduct = {
        ...state,
        activeProductReference: null,
      };

      redisService.get.mockResolvedValueOnce(
        JSON.stringify(stateWithoutProduct),
      );

      const result = await repository.findByConversationId(conversationId);

      expect(result?.activeProductReference).toBeNull();
      expect(result?.updatedAt).toBeInstanceOf(Date);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.findByConversationId('')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.get).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(repository.findByConversationId('   ')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.get).not.toHaveBeenCalled();
    });

    it('should reject invalid JSON stored in Redis', async () => {
      redisService.get.mockResolvedValueOnce('{invalid-json');

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('Stored conversation state contains invalid JSON.');
    });

    it('should reject a null JSON value', async () => {
      redisService.get.mockResolvedValueOnce('null');

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('Stored conversation state has an invalid structure.');
    });

    it('should reject a JSON value with missing required properties', async () => {
      redisService.get.mockResolvedValueOnce(
        JSON.stringify({
          conversationId,
          activeProductReference,
        }),
      );

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('Stored conversation state has an invalid structure.');
    });

    it('should reject a stored state with an empty conversation ID', async () => {
      redisService.get.mockResolvedValueOnce(
        JSON.stringify({
          ...state,
          conversationId: '',
        }),
      );

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('Conversation ID must not be empty.');
    });

    it('should reject a stored state with an invalid active product reference', async () => {
      redisService.get.mockResolvedValueOnce(
        JSON.stringify({
          ...state,
          activeProductReference: '   ',
        }),
      );

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('Active product reference must be null or non-empty.');
    });

    it('should reject a stored state with an invalid update timestamp', async () => {
      redisService.get.mockResolvedValueOnce(
        JSON.stringify({
          ...state,
          updatedAt: 'invalid-date',
        }),
      );

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('State update timestamp must be a valid date.');
    });

    it('should reject a state belonging to another conversation', async () => {
      redisService.get.mockResolvedValueOnce(
        JSON.stringify({
          ...state,
          conversationId: 'another-conversation',
        }),
      );

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow(
        'Stored conversation state belongs to another conversation.',
      );
    });

    it('should propagate Redis errors when retrieving state', async () => {
      redisService.get.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.findByConversationId(conversationId),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('delete', () => {
    it('should delete the conversation state from Redis', async () => {
      await repository.delete(conversationId);

      expect(redisService.del).toHaveBeenCalledWith(expectedKey);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.delete('')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.del).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(repository.delete('   ')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.del).not.toHaveBeenCalled();
    });

    it('should propagate Redis errors when deleting state', async () => {
      redisService.del.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(repository.delete(conversationId)).rejects.toThrow(
        'Redis connection failed',
      );
    });
  });
});
