import { ConversationHistoryUseCase } from '../conversation-history.use-case';

import { ConversationOwner } from '../../../models/conversation-owner.model';
import { ConversationTurn } from '../../../models/conversation-message.model';

import type { ConversationRepository } from '../../../repositories/conversation.repository';
import type { ConversationTurnRepository } from '../../../repositories/conversation-turn.repository';

describe('ConversationHistoryUseCase', () => {
  let useCase: ConversationHistoryUseCase;

  let conversationRepository: {
    findById: jest.Mock;
  };

  let conversationTurnRepository: {
    findRecent: jest.Mock;
    findByRequestId: jest.Mock;
    append: jest.Mock;
    deleteAll: jest.Mock;
  };

  const conversationId = 'conversation-123';

  const requester = {
    id: 'guest-123',
    type: 'guest',
  } as ConversationOwner;

  const conversation = {
    assertAccessible: jest.fn(),
  };

  const validTurn = {
    requestId: 'request-123',
    sequence: 1,
    messages: [
      {
        conversationId,
        role: 'user',
        content: 'Hello',
      },
      {
        conversationId,
        role: 'assistant',
        content: 'Hi!',
      },
    ],
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
  } as unknown as ConversationTurn;

  beforeEach(() => {
    jest.clearAllMocks();

    conversationRepository = {
      findById: jest.fn().mockResolvedValue(conversation),
    };

    conversationTurnRepository = {
      findRecent: jest.fn().mockResolvedValue([validTurn]),
      findByRequestId: jest.fn().mockResolvedValue(validTurn),
      append: jest.fn().mockResolvedValue(true),
      deleteAll: jest.fn().mockResolvedValue(undefined),
    };

    useCase = new ConversationHistoryUseCase(
      conversationRepository as unknown as ConversationRepository,
      conversationTurnRepository as unknown as ConversationTurnRepository,
    );
  });

  describe('getHistory', () => {
    it('should return recent conversation turns', async () => {
      // Retrieve conversation history after validating requester access.
      const result = await useCase.getHistory(conversationId, requester);

      expect(result).toEqual([validTurn]);

      expect(conversationRepository.findById).toHaveBeenCalledWith(
        conversationId,
      );

      expect(conversation.assertAccessible).toHaveBeenCalledWith(requester);

      expect(conversationTurnRepository.findRecent).toHaveBeenCalledWith(
        conversationId,
        20,
      );
    });

    it('should use the provided history limit', async () => {
      const result = await useCase.getHistory(conversationId, requester, 10);

      expect(result).toEqual([validTurn]);

      expect(conversationTurnRepository.findRecent).toHaveBeenCalledWith(
        conversationId,
        10,
      );
    });

    it('should accept the minimum history limit', async () => {
      await useCase.getHistory(conversationId, requester, 1);

      expect(conversationTurnRepository.findRecent).toHaveBeenCalledWith(
        conversationId,
        1,
      );
    });

    it('should accept the maximum history limit', async () => {
      await useCase.getHistory(conversationId, requester, 100);

      expect(conversationTurnRepository.findRecent).toHaveBeenCalledWith(
        conversationId,
        100,
      );
    });

    it.each([0, -1, 101, 1.5, NaN, Infinity])(
      'should reject an invalid history limit: %s',
      async (limit) => {
        await expect(
          useCase.getHistory(conversationId, requester, limit),
        ).rejects.toThrow('History limit must be between 1 and 100.');

        expect(conversationTurnRepository.findRecent).not.toHaveBeenCalled();
      },
    );

    it('should return an empty array when no history exists', async () => {
      conversationTurnRepository.findRecent.mockResolvedValue([]);

      const result = await useCase.getHistory(conversationId, requester);

      expect(result).toEqual([]);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(useCase.getHistory('', requester)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(conversationRepository.findById).not.toHaveBeenCalled();
      expect(conversationTurnRepository.findRecent).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(useCase.getHistory('   ', requester)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject an invalid requester identity', async () => {
      const invalidRequester = {
        id: '   ',
        type: 'guest',
      } as ConversationOwner;

      await expect(
        useCase.getHistory(conversationId, invalidRequester),
      ).rejects.toThrow('A valid requester identity is required.');

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject an unsupported requester type', async () => {
      const invalidRequester = {
        id: 'user-123',
        type: 'admin',
      } as unknown as ConversationOwner;

      await expect(
        useCase.getHistory(conversationId, invalidRequester),
      ).rejects.toThrow('A valid requester identity is required.');

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject when the conversation does not exist', async () => {
      conversationRepository.findById.mockResolvedValue(null);

      await expect(
        useCase.getHistory(conversationId, requester),
      ).rejects.toThrow('Conversation not found.');

      expect(conversationTurnRepository.findRecent).not.toHaveBeenCalled();
    });

    it('should reject when the requester cannot access the conversation', async () => {
      // Do not retrieve history when ownership validation fails.
      conversation.assertAccessible.mockImplementationOnce(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.getHistory(conversationId, requester),
      ).rejects.toThrow('Conversation access denied.');

      expect(conversationTurnRepository.findRecent).not.toHaveBeenCalled();
    });
  });

  describe('getTurn', () => {
    it('should return a turn matching the request ID', async () => {
      const result = await useCase.getTurn(
        conversationId,
        requester,
        'request-123',
      );

      expect(result).toBe(validTurn);

      expect(conversationTurnRepository.findByRequestId).toHaveBeenCalledWith(
        conversationId,
        'request-123',
      );
    });

    it('should return null when the requested turn does not exist', async () => {
      conversationTurnRepository.findByRequestId.mockResolvedValue(null);

      const result = await useCase.getTurn(
        conversationId,
        requester,
        'missing-request',
      );

      expect(result).toBeNull();
    });

    it('should reject an empty request ID', async () => {
      await expect(
        useCase.getTurn(conversationId, requester, ''),
      ).rejects.toThrow('Request ID is required.');

      expect(conversationTurnRepository.findByRequestId).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only request ID', async () => {
      await expect(
        useCase.getTurn(conversationId, requester, '   '),
      ).rejects.toThrow('Request ID is required.');

      expect(conversationTurnRepository.findByRequestId).not.toHaveBeenCalled();
    });

    it('should reject a non-string request ID', async () => {
      await expect(
        useCase.getTurn(conversationId, requester, null as unknown as string),
      ).rejects.toThrow('Request ID is required.');

      expect(conversationTurnRepository.findByRequestId).not.toHaveBeenCalled();
    });

    it('should validate conversation access before retrieving a turn', async () => {
      conversation.assertAccessible.mockImplementationOnce(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.getTurn(conversationId, requester, 'request-123'),
      ).rejects.toThrow('Conversation access denied.');

      expect(conversationTurnRepository.findByRequestId).not.toHaveBeenCalled();
    });

    it('should reject when the conversation does not exist', async () => {
      conversationRepository.findById.mockResolvedValue(null);

      await expect(
        useCase.getTurn(conversationId, requester, 'request-123'),
      ).rejects.toThrow('Conversation not found.');

      expect(conversationTurnRepository.findByRequestId).not.toHaveBeenCalled();
    });
  });

  describe('appendTurn', () => {
    it('should append a valid conversation turn', async () => {
      // Persist a complete turn after all its fields have been validated.
      const result = await useCase.appendTurn(
        conversationId,
        requester,
        validTurn,
      );

      expect(result).toBe(true);

      expect(conversationTurnRepository.append).toHaveBeenCalledWith(
        conversationId,
        validTurn,
      );
    });

    it('should return false when the repository rejects the append operation', async () => {
      conversationTurnRepository.append.mockResolvedValue(false);

      const result = await useCase.appendTurn(
        conversationId,
        requester,
        validTurn,
      );

      expect(result).toBe(false);
    });

    it('should reject a null conversation turn', async () => {
      await expect(
        useCase.appendTurn(
          conversationId,
          requester,
          null as unknown as ConversationTurn,
        ),
      ).rejects.toThrow('A valid conversation turn is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a missing request ID', async () => {
      const invalidTurn = {
        ...validTurn,
        requestId: '',
      } as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('Turn request ID is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only request ID', async () => {
      const invalidTurn = {
        ...validTurn,
        requestId: '   ',
      } as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('Turn request ID is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a non-string request ID', async () => {
      const invalidTurn = {
        ...validTurn,
        requestId: 123,
      } as unknown as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('Turn request ID is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'should reject an invalid turn sequence: %s',
      async (sequence) => {
        const invalidTurn = {
          ...validTurn,
          sequence,
        } as ConversationTurn;

        await expect(
          useCase.appendTurn(conversationId, requester, invalidTurn),
        ).rejects.toThrow('Turn sequence must be a positive safe integer.');

        expect(conversationTurnRepository.append).not.toHaveBeenCalled();
      },
    );

    it('should reject a turn without messages', async () => {
      const invalidTurn = {
        ...validTurn,
        messages: [],
      } as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('A conversation turn must contain messages.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a non-array messages value', async () => {
      const invalidTurn = {
        ...validTurn,
        messages: null,
      } as unknown as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('A conversation turn must contain messages.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a null message', async () => {
      const invalidTurn = {
        ...validTurn,
        messages: [null],
      } as unknown as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow(
        'All turn messages must belong to the requested conversation.',
      );

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a message belonging to another conversation', async () => {
      // Every message must belong to the conversation receiving the turn.
      const invalidTurn = {
        ...validTurn,
        messages: [
          ...validTurn.messages,
          {
            conversationId: 'another-conversation',
            role: 'assistant',
            content: 'Unauthorized message',
          },
        ],
      } as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow(
        'All turn messages must belong to the requested conversation.',
      );

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a message without a conversation ID', async () => {
      const invalidTurn = {
        ...validTurn,
        messages: [
          {
            role: 'user',
            content: 'Hello',
          },
        ],
      } as unknown as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow(
        'All turn messages must belong to the requested conversation.',
      );

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a missing creation date', async () => {
      const invalidTurn = {
        ...validTurn,
        createdAt: undefined,
      } as unknown as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('A valid turn creation date is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject an invalid creation date', async () => {
      const invalidTurn = {
        ...validTurn,
        createdAt: new Date('invalid-date'),
      } as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('A valid turn creation date is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject a non-Date creation value', async () => {
      const invalidTurn = {
        ...validTurn,
        createdAt: '2026-01-01',
      } as unknown as ConversationTurn;

      await expect(
        useCase.appendTurn(conversationId, requester, invalidTurn),
      ).rejects.toThrow('A valid turn creation date is required.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject when the requester cannot access the conversation', async () => {
      conversation.assertAccessible.mockImplementationOnce(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.appendTurn(conversationId, requester, validTurn),
      ).rejects.toThrow('Conversation access denied.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });

    it('should reject when the conversation does not exist', async () => {
      conversationRepository.findById.mockResolvedValue(null);

      await expect(
        useCase.appendTurn(conversationId, requester, validTurn),
      ).rejects.toThrow('Conversation not found.');

      expect(conversationTurnRepository.append).not.toHaveBeenCalled();
    });
  });

  describe('clearHistory', () => {
    it('should delete all conversation history after validating access', async () => {
      // Delete history only after confirming the requester can access the conversation.
      await expect(
        useCase.clearHistory(conversationId, requester),
      ).resolves.toBeUndefined();

      expect(conversationRepository.findById).toHaveBeenCalledWith(
        conversationId,
      );

      expect(conversation.assertAccessible).toHaveBeenCalledWith(requester);

      expect(conversationTurnRepository.deleteAll).toHaveBeenCalledWith(
        conversationId,
      );
    });

    it('should reject an empty conversation ID', async () => {
      await expect(useCase.clearHistory('', requester)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(conversationTurnRepository.deleteAll).not.toHaveBeenCalled();
    });

    it('should reject an invalid requester identity', async () => {
      const invalidRequester = {
        id: '',
        type: 'guest',
      } as ConversationOwner;

      await expect(
        useCase.clearHistory(conversationId, invalidRequester),
      ).rejects.toThrow('A valid requester identity is required.');

      expect(conversationTurnRepository.deleteAll).not.toHaveBeenCalled();
    });

    it('should reject when the conversation does not exist', async () => {
      conversationRepository.findById.mockResolvedValue(null);

      await expect(
        useCase.clearHistory(conversationId, requester),
      ).rejects.toThrow('Conversation not found.');

      expect(conversationTurnRepository.deleteAll).not.toHaveBeenCalled();
    });

    it('should reject when the requester cannot access the conversation', async () => {
      conversation.assertAccessible.mockImplementationOnce(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.clearHistory(conversationId, requester),
      ).rejects.toThrow('Conversation access denied.');

      expect(conversationTurnRepository.deleteAll).not.toHaveBeenCalled();
    });
  });
});
