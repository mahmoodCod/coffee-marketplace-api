import { RedisConversationTurnRepository } from '../redis-conversation-turn.repository';
import { RedisService } from '../../../../../../redis/redis.service';
import type { ConversationTurn } from '../../../../domain/models/conversation-message.model';

describe('RedisConversationTurnRepository', () => {
  let repository: RedisConversationTurnRepository;

  let redisService: {
    eval: jest.Mock;
    lrange: jest.Mock;
    get: jest.Mock;
  };

  const conversationId = 'conversation-123';
  const requestId = 'request-123';
  const createdAt = new Date('2026-12-21T10:00:00.000Z');

  const createTurn = (
    overrides: Partial<ConversationTurn> = {},
  ): ConversationTurn =>
    ({
      requestId,
      sequence: 1,
      createdAt,
      messages: [
        {
          id: 'message-123',
          conversationId,
          role: 'user',
          content: 'Hello',
          createdAt,
        },
      ],
      ...overrides,
    }) as ConversationTurn;

  const createSerializedTurn = (
    turn: ConversationTurn = createTurn(),
  ): string => JSON.stringify(turn);

  const keys = {
    list: `support-chat:{${conversationId}}:turns:list`,
    sequence: `support-chat:{${conversationId}}:turns:sequence`,
    requests: `support-chat:{${conversationId}}:turns:requests`,
    request: `support-chat:{${conversationId}}:turns:request:${requestId}`,
  };

  beforeEach(() => {
    // Reset Redis mocks to isolate each repository test.
    redisService = {
      eval: jest.fn().mockResolvedValue(1),
      lrange: jest.fn().mockResolvedValue([]),
      get: jest.fn().mockResolvedValue(null),
    };

    repository = new RedisConversationTurnRepository(
      redisService as unknown as RedisService,
    );
  });

  describe('append', () => {
    it('should append a conversation turn successfully', async () => {
      const turn = createTurn();

      const result = await repository.append(conversationId, turn);

      expect(result).toBe(true);

      // Verify that the Lua script receives all expected Redis keys and arguments.
      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('RPUSH'"),
        4,
        keys.list,
        keys.sequence,
        keys.requests,
        keys.request,
        requestId,
        1,
        JSON.stringify(turn),
        24 * 60 * 60,
      );
    });

    it('should return false when Redis reports a duplicate request', async () => {
      redisService.eval.mockResolvedValueOnce(0);

      const result = await repository.append(conversationId, createTurn());

      expect(result).toBe(false);
    });

    it('should reject an invalid conversation sequence', async () => {
      redisService.eval.mockResolvedValueOnce(-1);

      await expect(
        repository.append(conversationId, createTurn()),
      ).rejects.toThrow('Invalid conversation turn sequence.');
    });

    it('should reject an unexpected Redis append result', async () => {
      redisService.eval.mockResolvedValueOnce(99);

      await expect(
        repository.append(conversationId, createTurn()),
      ).rejects.toThrow('Unexpected Redis append result.');
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.append('', createTurn())).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(repository.append('   ', createTurn())).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a missing conversation turn', async () => {
      await expect(
        repository.append(conversationId, null as unknown as ConversationTurn),
      ).rejects.toThrow('A valid conversation turn is required.');

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject an empty request ID', async () => {
      const turn = createTurn({ requestId: '' });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Request ID is required.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only request ID', async () => {
      const turn = createTurn({ requestId: '   ' });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Request ID is required.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a non-string request ID', async () => {
      const turn = createTurn({
        requestId: 123 as unknown as string,
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Request ID is required.',
      );
    });

    it('should reject a zero sequence number', async () => {
      const turn = createTurn({ sequence: 0 });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Turn sequence must be a positive safe integer.',
      );
    });

    it('should reject a negative sequence number', async () => {
      const turn = createTurn({ sequence: -1 });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Turn sequence must be a positive safe integer.',
      );
    });

    it('should reject a non-integer sequence number', async () => {
      const turn = createTurn({ sequence: 1.5 });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Turn sequence must be a positive safe integer.',
      );
    });

    it('should reject an unsafe sequence number', async () => {
      const turn = createTurn({
        sequence: Number.MAX_SAFE_INTEGER + 1,
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Turn sequence must be a positive safe integer.',
      );
    });

    it('should reject an empty messages array', async () => {
      const turn = createTurn({ messages: [] });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'A conversation turn must contain messages.',
      );
    });

    it('should reject an invalid turn creation date', async () => {
      const turn = createTurn({
        createdAt: new Date('invalid-date'),
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Turn creation date is invalid.',
      );
    });

    it('should reject a non-Date turn creation timestamp', async () => {
      const turn = createTurn({
        createdAt: '2026-12-21' as unknown as Date,
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Turn creation date is invalid.',
      );
    });

    it('should reject a message without a conversation ID', async () => {
      const turn = createTurn({
        messages: [
          {
            conversationId: undefined,
            createdAt,
          } as unknown as ConversationTurn['messages'][number],
        ],
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Message conversation ID is required.',
      );
    });

    it('should reject a message with an empty conversation ID', async () => {
      const turn = createTurn({
        messages: [
          {
            conversationId: '',
            createdAt,
          } as ConversationTurn['messages'][number],
        ],
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Message conversation ID is invalid.',
      );
    });

    it('should reject a message with an invalid creation date', async () => {
      const turn = createTurn({
        messages: [
          {
            conversationId,
            createdAt: new Date('invalid-date'),
          } as ConversationTurn['messages'][number],
        ],
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Message creation date is invalid.',
      );
    });

    it('should reject a message with a non-Date creation timestamp', async () => {
      const turn = createTurn({
        messages: [
          {
            conversationId,
            createdAt: '2026-12-21' as unknown as Date,
          } as ConversationTurn['messages'][number],
        ],
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'Message creation date is invalid.',
      );
    });

    it('should reject messages belonging to another conversation', async () => {
      const turn = createTurn({
        messages: [
          {
            conversationId: 'another-conversation',
            createdAt,
          } as ConversationTurn['messages'][number],
        ],
      });

      await expect(repository.append(conversationId, turn)).rejects.toThrow(
        'All messages must belong to the target conversation.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should propagate Redis errors when appending a turn', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.append(conversationId, createTurn()),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('findRecent', () => {
    it('should return recent conversation turns in chronological order', async () => {
      const firstTurn = createTurn({ sequence: 1 });
      const secondTurn = createTurn({
        requestId: 'request-456',
        sequence: 2,
      });

      redisService.lrange.mockResolvedValueOnce([
        createSerializedTurn(firstTurn),
        createSerializedTurn(secondTurn),
      ]);

      const result = await repository.findRecent(conversationId, 2);

      expect(redisService.lrange).toHaveBeenCalledWith(keys.list, -2, -1);

      expect(result).toHaveLength(2);
      expect(result[0].sequence).toBe(1);
      expect(result[1].sequence).toBe(2);
    });

    it('should restore turn and message creation dates', async () => {
      redisService.lrange.mockResolvedValueOnce([createSerializedTurn()]);

      const result = await repository.findRecent(conversationId, 10);

      expect(result[0].createdAt).toBeInstanceOf(Date);
      expect(result[0].messages[0].createdAt).toBeInstanceOf(Date);
    });

    it('should return an empty array when no turns exist', async () => {
      redisService.lrange.mockResolvedValueOnce([]);

      const result = await repository.findRecent(conversationId, 10);

      expect(result).toEqual([]);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.findRecent('', 10)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(redisService.lrange).not.toHaveBeenCalled();
    });

    it('should reject a zero history limit', async () => {
      await expect(repository.findRecent(conversationId, 0)).rejects.toThrow(
        'History limit must be a positive safe integer.',
      );
    });

    it('should reject a negative history limit', async () => {
      await expect(repository.findRecent(conversationId, -1)).rejects.toThrow(
        'History limit must be a positive safe integer.',
      );
    });

    it('should reject a fractional history limit', async () => {
      await expect(repository.findRecent(conversationId, 1.5)).rejects.toThrow(
        'History limit must be a positive safe integer.',
      );
    });

    it('should reject an unsafe history limit', async () => {
      await expect(
        repository.findRecent(conversationId, Number.MAX_SAFE_INTEGER + 1),
      ).rejects.toThrow('History limit must be a positive safe integer.');
    });

    it('should reject a non-numeric history limit', async () => {
      await expect(
        repository.findRecent(conversationId, '10' as unknown as number),
      ).rejects.toThrow('History limit must be a positive safe integer.');
    });

    it('should propagate Redis errors when retrieving recent turns', async () => {
      redisService.lrange.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(repository.findRecent(conversationId, 10)).rejects.toThrow(
        'Redis connection failed',
      );
    });
  });

  describe('findByRequestId', () => {
    it('should return a turn matching the request ID', async () => {
      redisService.get.mockResolvedValueOnce(createSerializedTurn());

      const result = await repository.findByRequestId(
        conversationId,
        requestId,
      );

      expect(redisService.get).toHaveBeenCalledWith(keys.request);
      expect(result?.requestId).toBe(requestId);
      expect(result?.createdAt).toBeInstanceOf(Date);
    });

    it('should return null when the request does not exist', async () => {
      redisService.get.mockResolvedValueOnce(null);

      const result = await repository.findByRequestId(
        conversationId,
        requestId,
      );

      expect(result).toBeNull();
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.findByRequestId('', requestId)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(redisService.get).not.toHaveBeenCalled();
    });

    it('should reject an empty request ID', async () => {
      await expect(
        repository.findByRequestId(conversationId, ''),
      ).rejects.toThrow('Request ID is required.');

      expect(redisService.get).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only request ID', async () => {
      await expect(
        repository.findByRequestId(conversationId, '   '),
      ).rejects.toThrow('Request ID is required.');
    });

    it('should reject a non-string request ID', async () => {
      await expect(
        repository.findByRequestId(conversationId, 123 as unknown as string),
      ).rejects.toThrow('Request ID is required.');
    });

    it('should propagate Redis errors when retrieving a turn', async () => {
      redisService.get.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.findByRequestId(conversationId, requestId),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('deleteAll', () => {
    it('should execute the atomic history deletion script', async () => {
      await repository.deleteAll(conversationId);

      // Verify that the deletion script removes request keys and history metadata.
      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('SMEMBERS'"),
        3,
        keys.list,
        keys.sequence,
        keys.requests,
        `support-chat:{${conversationId}}:turns:request:`,
      );
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.deleteAll('')).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(repository.deleteAll('   ')).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should propagate Redis errors when deleting conversation history', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(repository.deleteAll(conversationId)).rejects.toThrow(
        'Redis connection failed',
      );
    });
  });

  describe('deserialization', () => {
    it('should reject malformed JSON stored in Redis', async () => {
      redisService.lrange.mockResolvedValueOnce(['{invalid-json']);

      await expect(repository.findRecent(conversationId, 10)).rejects.toThrow();
    });

    it('should reject malformed JSON retrieved by request ID', async () => {
      redisService.get.mockResolvedValueOnce('{invalid-json');

      await expect(
        repository.findByRequestId(conversationId, requestId),
      ).rejects.toThrow();
    });

    it('should reject a JSON value that is null', async () => {
      redisService.lrange.mockResolvedValueOnce(['null']);

      await expect(repository.findRecent(conversationId, 10)).rejects.toThrow();
    });

    it('should reject a JSON value that is not an object', async () => {
      redisService.lrange.mockResolvedValueOnce(['"invalid"']);

      await expect(repository.findRecent(conversationId, 10)).rejects.toThrow();
    });

    it('should reject a turn with a non-array messages property', async () => {
      redisService.lrange.mockResolvedValueOnce([
        JSON.stringify({
          requestId,
          sequence: 1,
          createdAt,
          messages: null,
        }),
      ]);

      await expect(repository.findRecent(conversationId, 10)).rejects.toThrow();
    });
  });
});
