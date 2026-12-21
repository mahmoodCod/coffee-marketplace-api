import { Conversation } from '../../../../domain/entities/conversation.entity';
import { ConversationOwner } from '../../../../domain/models/conversation-owner.model';
import { ConversationRepository } from '../../../../domain/repositories/conversation.repository';
import { ConversationLifecycleUseCase } from '../conversation-lifecycle.use-case';

describe('ConversationLifecycleUseCase', () => {
  let useCase: ConversationLifecycleUseCase;

  // Mock the conversation aggregate to isolate lifecycle use case behavior.
  const mockConversation = {
    id: 'conversation-1',
    close: jest.fn(),
    refreshExpiration: jest.fn(),
    transferOwnership: jest.fn(),
    assertAccessible: jest.fn(),
  };

  // Mock the repository to avoid database dependencies.
  const mockConversationRepository = {
    create: jest.fn(),
    findById: jest.fn(),
    save: jest.fn(),
    transferOwnership: jest.fn(),
  };

  // Define valid guest and authenticated user identities.
  const guestOwner = {
    id: 'guest-1',
    type: 'guest',
  } as ConversationOwner;

  const userOwner = {
    id: 'user-1',
    type: 'user',
  } as ConversationOwner;

  const conversationId = 'conversation-1';

  beforeEach(() => {
    // Reset mocks to prevent state leakage between tests.
    jest.clearAllMocks();

    mockConversationRepository.create.mockResolvedValue(undefined);
    mockConversationRepository.findById.mockResolvedValue(mockConversation);
    mockConversationRepository.save.mockResolvedValue(undefined);
    mockConversationRepository.transferOwnership.mockResolvedValue(undefined);

    mockConversation.close.mockImplementation(() => undefined);
    mockConversation.refreshExpiration.mockImplementation(() => undefined);
    mockConversation.transferOwnership.mockImplementation(() => undefined);
    mockConversation.assertAccessible.mockImplementation(() => undefined);

    useCase = new ConversationLifecycleUseCase(
      mockConversationRepository as unknown as ConversationRepository,
    );
  });

  describe('create', () => {
    it('should create a conversation for a guest owner', async () => {
      // Create a conversation with a valid guest identity and lifetime.
      const ttlSeconds = 3600;

      const result = await useCase.create(guestOwner, ttlSeconds);

      // Verify that the generated conversation has a valid UUID.
      expect(result.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );

      expect(result.owner).toEqual(guestOwner);

      // Verify that the expiration time matches the requested lifetime.
      expect(result.expiresAt.getTime() - result.createdAt.getTime()).toBe(
        ttlSeconds * 1000,
      );

      // Ensure the newly created conversation is persisted.
      expect(mockConversationRepository.create).toHaveBeenCalledWith(result);
    });

    it('should create a conversation for an authenticated user', async () => {
      // Create a conversation owned by an authenticated user.
      const result = await useCase.create(userOwner, 1800);

      expect(result.owner).toEqual(userOwner);
      expect(mockConversationRepository.create).toHaveBeenCalledWith(result);
    });

    it('should reject an invalid owner', async () => {
      // Invalid owner identities must never create conversations.
      await expect(
        useCase.create({ id: '', type: 'user' } as ConversationOwner, 3600),
      ).rejects.toThrow('A valid conversation owner is required.');

      expect(mockConversationRepository.create).not.toHaveBeenCalled();
    });

    it('should reject an unsupported owner type', async () => {
      // Only guest and authenticated user owners are supported.
      await expect(
        useCase.create({ id: 'owner-1', type: 'admin' } as never, 3600),
      ).rejects.toThrow('A valid conversation owner is required.');
    });

    it('should reject a zero TTL', async () => {
      // Conversation lifetime must be greater than zero.
      await expect(useCase.create(guestOwner, 0)).rejects.toThrow(
        'TTL must be a positive safe integer.',
      );

      expect(mockConversationRepository.create).not.toHaveBeenCalled();
    });

    it('should reject a negative TTL', async () => {
      // Negative conversation lifetimes are invalid.
      await expect(useCase.create(guestOwner, -60)).rejects.toThrow(
        'TTL must be a positive safe integer.',
      );
    });

    it('should reject a fractional TTL', async () => {
      // TTL values must be safe integers.
      await expect(useCase.create(guestOwner, 10.5)).rejects.toThrow(
        'TTL must be a positive safe integer.',
      );
    });
  });

  describe('get', () => {
    it('should return an accessible conversation', async () => {
      // Retrieve a conversation owned by the requesting user.
      const result = await useCase.get(conversationId, guestOwner);

      expect(result).toBe(mockConversation);

      // Verify that the repository lookup uses the requested conversation ID.
      expect(mockConversationRepository.findById).toHaveBeenCalledWith(
        conversationId,
      );

      // Verify that aggregate-level access validation is performed.
      expect(mockConversation.assertAccessible).toHaveBeenCalledWith(
        guestOwner,
      );
    });

    it('should reject an empty conversation ID', async () => {
      // Empty identifiers must be rejected before repository lookup.
      await expect(useCase.get('   ', guestOwner)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(mockConversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject a conversation that does not exist', async () => {
      // Simulate a missing conversation.
      mockConversationRepository.findById.mockResolvedValue(null);

      await expect(useCase.get(conversationId, guestOwner)).rejects.toThrow(
        'Conversation not found.',
      );
    });

    it('should reject access when ownership validation fails', async () => {
      // Simulate an ownership violation inside the conversation aggregate.
      mockConversation.assertAccessible.mockImplementation(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(useCase.get(conversationId, guestOwner)).rejects.toThrow(
        'Conversation access denied.',
      );
    });
  });

  describe('close', () => {
    it('should close an accessible conversation and persist it', async () => {
      // Close an active conversation owned by the requester.
      await useCase.close(conversationId, guestOwner);

      // Verify that the domain aggregate handles the closing operation.
      expect(mockConversation.close).toHaveBeenCalledTimes(1);

      // Ensure the updated conversation is persisted.
      expect(mockConversationRepository.save).toHaveBeenCalledWith(
        mockConversation,
      );
    });

    it('should not close a conversation when access is denied', async () => {
      // Simulate a failed ownership check.
      mockConversation.assertAccessible.mockImplementation(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(useCase.close(conversationId, guestOwner)).rejects.toThrow(
        'Conversation access denied.',
      );

      // A denied request must not modify or persist the conversation.
      expect(mockConversation.close).not.toHaveBeenCalled();
      expect(mockConversationRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('refreshExpiration', () => {
    it('should refresh expiration and persist the conversation', async () => {
      // Extend the lifetime of an accessible conversation.
      const result = await useCase.refreshExpiration(
        conversationId,
        guestOwner,
        7200,
      );

      // Verify that the aggregate receives the requested lifetime.
      expect(mockConversation.refreshExpiration).toHaveBeenCalledWith(7200);

      // Ensure the updated conversation is saved.
      expect(mockConversationRepository.save).toHaveBeenCalledWith(
        mockConversation,
      );

      expect(result).toBe(mockConversation);
    });

    it('should reject an invalid TTL', async () => {
      // Invalid lifetime values must not modify the conversation.
      await expect(
        useCase.refreshExpiration(conversationId, guestOwner, -100),
      ).rejects.toThrow('TTL must be a positive safe integer.');

      expect(mockConversation.refreshExpiration).not.toHaveBeenCalled();
      expect(mockConversationRepository.save).not.toHaveBeenCalled();
    });

    it('should not refresh expiration when access is denied', async () => {
      // Simulate an ownership validation failure.
      mockConversation.assertAccessible.mockImplementation(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.refreshExpiration(conversationId, guestOwner, 3600),
      ).rejects.toThrow('Conversation access denied.');

      expect(mockConversation.refreshExpiration).not.toHaveBeenCalled();
      expect(mockConversationRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('transferOwnership', () => {
    it('should transfer a guest conversation to an authenticated user with explicit consent', async () => {
      // Transfer ownership only after explicit guest confirmation.
      const result = await useCase.transferOwnership(
        conversationId,
        guestOwner,
        userOwner,
        true,
      );

      // Verify that the domain aggregate receives the new owner.
      expect(mockConversation.transferOwnership).toHaveBeenCalledWith(
        userOwner,
      );

      // Ensure the repository receives both the updated conversation and old owner.
      expect(mockConversationRepository.transferOwnership).toHaveBeenCalledWith(
        mockConversation,
        guestOwner,
      );

      expect(result).toBe(mockConversation);
    });

    it('should reject ownership transfer without explicit consent', async () => {
      // A guest must explicitly approve the ownership transfer.
      await expect(
        useCase.transferOwnership(conversationId, guestOwner, userOwner, false),
      ).rejects.toThrow('Explicit user consent is required.');

      // No ownership change should occur without consent.
      expect(mockConversation.transferOwnership).not.toHaveBeenCalled();
      expect(
        mockConversationRepository.transferOwnership,
      ).not.toHaveBeenCalled();
    });

    it('should reject transfers from authenticated users', async () => {
      // Only guest-owned conversations can be transferred.
      await expect(
        useCase.transferOwnership(
          conversationId,
          userOwner,
          { id: 'user-2', type: 'user' } as ConversationOwner,
          true,
        ),
      ).rejects.toThrow(
        'Only guest conversations can be transferred to users.',
      );

      expect(
        mockConversationRepository.transferOwnership,
      ).not.toHaveBeenCalled();
    });

    it('should reject transfers to another guest', async () => {
      // The new owner must be an authenticated user.
      await expect(
        useCase.transferOwnership(
          conversationId,
          guestOwner,
          { id: 'guest-2', type: 'guest' } as ConversationOwner,
          true,
        ),
      ).rejects.toThrow(
        'Only guest conversations can be transferred to users.',
      );
    });

    it('should reject an invalid new owner', async () => {
      // Ownership transfer requires a valid destination identity.
      await expect(
        useCase.transferOwnership(
          conversationId,
          guestOwner,
          { id: '', type: 'user' } as ConversationOwner,
          true,
        ),
      ).rejects.toThrow('A valid conversation owner is required.');
    });

    it('should not transfer ownership when conversation access is denied', async () => {
      // Simulate an ownership validation failure for the current guest.
      mockConversation.assertAccessible.mockImplementation(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.transferOwnership(conversationId, guestOwner, userOwner, true),
      ).rejects.toThrow('Conversation access denied.');

      // Ensure that neither the aggregate nor repository changes ownership.
      expect(mockConversation.transferOwnership).not.toHaveBeenCalled();
      expect(
        mockConversationRepository.transferOwnership,
      ).not.toHaveBeenCalled();
    });
  });
});
