import { ConversationStateUseCase } from '../conversation-state.use-case';

import { ConversationOwner } from '../../../models/conversation-owner.model';
import { ConversationState } from '../../../models/conversation-state.model';

import type { ConversationRepository } from '../../../repositories/conversation.repository';
import type { ConversationStateRepository } from '../../../repositories/conversation-state.repository';
import type { ProductReferenceRepository } from '../../../repositories/product-reference.repository';

describe('ConversationStateUseCase', () => {
  let useCase: ConversationStateUseCase;

  let conversationRepository: {
    findById: jest.Mock;
  };

  let conversationStateRepository: {
    findByConversationId: jest.Mock;
    save: jest.Mock;
  };

  let productReferenceRepository: {
    findByReference: jest.Mock;
  };

  const conversationId = 'conversation-123';

  const requester = {
    id: 'guest-123',
    type: 'guest',
  } as ConversationOwner;

  const conversation = {
    assertAccessible: jest.fn(),
    assertActive: jest.fn(),
  };

  const state = {
    conversationId,
    activeProductReference: 'prod_1234567890abcdef1234567890abcdef',
  } as ConversationState;

  const productReference = {
    conversationId,
    reference: state.activeProductReference,
    productId: 'product-123',
  };

  beforeEach(() => {
    jest.clearAllMocks();

    conversationRepository = {
      findById: jest.fn().mockResolvedValue(conversation),
    };

    conversationStateRepository = {
      findByConversationId: jest.fn().mockResolvedValue(state),
      save: jest.fn().mockResolvedValue(undefined),
    };

    productReferenceRepository = {
      findByReference: jest.fn().mockResolvedValue(productReference),
    };

    useCase = new ConversationStateUseCase(
      conversationRepository as unknown as ConversationRepository,
      conversationStateRepository as unknown as ConversationStateRepository,
      productReferenceRepository as unknown as ProductReferenceRepository,
    );
  });

  describe('get', () => {
    it('should return the conversation state when the conversation is accessible', async () => {
      // Retrieve the state after validating conversation ownership and status.
      const result = await useCase.get(conversationId, requester);

      expect(result).toBe(state);

      expect(conversationRepository.findById).toHaveBeenCalledWith(
        conversationId,
      );

      expect(conversation.assertAccessible).toHaveBeenCalledWith(requester);
      expect(conversation.assertActive).toHaveBeenCalledTimes(1);

      expect(
        conversationStateRepository.findByConversationId,
      ).toHaveBeenCalledWith(conversationId);
    });

    it('should return null when the conversation has no stored state', async () => {
      // A conversation without persisted state should not be treated as an error.
      conversationStateRepository.findByConversationId.mockResolvedValue(null);

      const result = await useCase.get(conversationId, requester);

      expect(result).toBeNull();

      expect(
        conversationStateRepository.findByConversationId,
      ).toHaveBeenCalledWith(conversationId);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(useCase.get('', requester)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(useCase.get('   ', requester)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject a requester without an ID', async () => {
      const invalidRequester = {
        id: '',
        type: 'guest',
      } as ConversationOwner;

      await expect(
        useCase.get(conversationId, invalidRequester),
      ).rejects.toThrow('Conversation requester is required.');

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject a requester with a whitespace-only ID', async () => {
      const invalidRequester = {
        id: '   ',
        type: 'guest',
      } as ConversationOwner;

      await expect(
        useCase.get(conversationId, invalidRequester),
      ).rejects.toThrow('Conversation requester is required.');

      expect(conversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject when the conversation does not exist', async () => {
      conversationRepository.findById.mockResolvedValue(null);

      await expect(useCase.get(conversationId, requester)).rejects.toThrow(
        'Conversation not found.',
      );

      expect(
        conversationStateRepository.findByConversationId,
      ).not.toHaveBeenCalled();
    });

    it('should reject when the requester does not own the conversation', async () => {
      // Ownership validation must happen before checking the conversation status.
      conversation.assertAccessible.mockImplementationOnce(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(useCase.get(conversationId, requester)).rejects.toThrow(
        'Conversation access denied.',
      );

      expect(conversation.assertAccessible).toHaveBeenCalledWith(requester);
      expect(conversation.assertActive).not.toHaveBeenCalled();

      expect(
        conversationStateRepository.findByConversationId,
      ).not.toHaveBeenCalled();
    });

    it('should reject when the conversation is closed or expired', async () => {
      conversation.assertActive.mockImplementationOnce(() => {
        throw new Error('Conversation is not active.');
      });

      await expect(useCase.get(conversationId, requester)).rejects.toThrow(
        'Conversation is not active.',
      );

      expect(conversation.assertAccessible).toHaveBeenCalledWith(requester);
      expect(conversation.assertActive).toHaveBeenCalledTimes(1);

      expect(
        conversationStateRepository.findByConversationId,
      ).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('should save the state when the conversation and product reference are valid', async () => {
      // Persist state only after validating its conversation and product reference.
      await expect(
        useCase.update(conversationId, requester, state),
      ).resolves.toBeUndefined();

      expect(conversationRepository.findById).toHaveBeenCalledWith(
        conversationId,
      );

      expect(conversation.assertAccessible).toHaveBeenCalledWith(requester);
      expect(conversation.assertActive).toHaveBeenCalledTimes(1);

      expect(productReferenceRepository.findByReference).toHaveBeenCalledWith(
        conversationId,
        state.activeProductReference,
      );

      expect(conversationStateRepository.save).toHaveBeenCalledWith(state);
    });

    it('should save the state without looking up a product reference when none is active', async () => {
      const stateWithoutProductReference = {
        conversationId,
        activeProductReference: null,
      } as ConversationState;

      // Product reference validation is unnecessary when no product is selected.
      await expect(
        useCase.update(conversationId, requester, stateWithoutProductReference),
      ).resolves.toBeUndefined();

      expect(productReferenceRepository.findByReference).not.toHaveBeenCalled();

      expect(conversationStateRepository.save).toHaveBeenCalledWith(
        stateWithoutProductReference,
      );
    });

    it('should reject when the state belongs to a different conversation', async () => {
      const mismatchedState = {
        conversationId: 'another-conversation',
        activeProductReference: null,
      } as ConversationState;

      await expect(
        useCase.update(conversationId, requester, mismatchedState),
      ).rejects.toThrow('Conversation state does not match the conversation.');

      expect(productReferenceRepository.findByReference).not.toHaveBeenCalled();
      expect(conversationStateRepository.save).not.toHaveBeenCalled();
    });

    it('should reject when the product reference does not exist', async () => {
      productReferenceRepository.findByReference.mockResolvedValue(null);

      await expect(
        useCase.update(conversationId, requester, state),
      ).rejects.toThrow('Product reference is not accessible.');

      expect(conversationStateRepository.save).not.toHaveBeenCalled();
    });

    it('should reject when the product reference belongs to another conversation', async () => {
      // A reference returned for another conversation must never be accepted.
      productReferenceRepository.findByReference.mockResolvedValue({
        ...productReference,
        conversationId: 'another-conversation',
      });

      await expect(
        useCase.update(conversationId, requester, state),
      ).rejects.toThrow('Product reference is not accessible.');

      expect(conversationStateRepository.save).not.toHaveBeenCalled();
    });

    it('should reject when the requester does not own the conversation', async () => {
      conversation.assertAccessible.mockImplementationOnce(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(
        useCase.update(conversationId, requester, state),
      ).rejects.toThrow('Conversation access denied.');

      expect(conversation.assertActive).not.toHaveBeenCalled();
      expect(productReferenceRepository.findByReference).not.toHaveBeenCalled();
      expect(conversationStateRepository.save).not.toHaveBeenCalled();
    });

    it('should reject when the conversation is not active', async () => {
      conversation.assertActive.mockImplementationOnce(() => {
        throw new Error('Conversation is not active.');
      });

      await expect(
        useCase.update(conversationId, requester, state),
      ).rejects.toThrow('Conversation is not active.');

      expect(productReferenceRepository.findByReference).not.toHaveBeenCalled();
      expect(conversationStateRepository.save).not.toHaveBeenCalled();
    });

    it('should reject when the conversation does not exist', async () => {
      conversationRepository.findById.mockResolvedValue(null);

      await expect(
        useCase.update(conversationId, requester, state),
      ).rejects.toThrow('Conversation not found.');

      expect(productReferenceRepository.findByReference).not.toHaveBeenCalled();
      expect(conversationStateRepository.save).not.toHaveBeenCalled();
    });
  });
});
