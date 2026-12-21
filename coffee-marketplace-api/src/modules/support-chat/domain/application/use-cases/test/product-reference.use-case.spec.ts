import { ConversationOwner } from '../../../models/conversation-owner.model';
import { ProductReferenceUseCase } from '../product-reference.use-case';
import { ConversationRepository } from '../../../repositories/conversation.repository';
import { ProductReferenceRepository } from '../../../repositories/product-reference.repository';

describe('ProductReferenceUseCase', () => {
  let useCase: ProductReferenceUseCase;

  // Mock conversation methods to isolate ownership and lifecycle checks.
  const mockConversation = {
    id: 'conversation-1',
    assertAccessible: jest.fn(),
    assertActive: jest.fn(),
  };

  // Mock repositories to avoid database and Redis dependencies.
  const mockConversationRepository = {
    findById: jest.fn(),
  };

  const mockProductReferenceRepository = {
    save: jest.fn(),
    findByReference: jest.fn(),
    findAllByConversationId: jest.fn(),
    delete: jest.fn(),
    deleteAllByConversationId: jest.fn(),
    replaceAll: jest.fn(),
  };

  // Use a valid requester identity for conversation ownership checks.
  const requester = {
    id: 'user-1',
    type: 'user',
  } as ConversationOwner;

  const conversationId = 'conversation-1';

  beforeEach(() => {
    // Reset mock behavior and history before every test.
    jest.clearAllMocks();

    mockConversationRepository.findById.mockResolvedValue(mockConversation);

    mockConversation.assertAccessible.mockImplementation(() => undefined);
    mockConversation.assertActive.mockImplementation(() => undefined);

    mockProductReferenceRepository.save.mockResolvedValue(undefined);
    mockProductReferenceRepository.findByReference.mockResolvedValue(null);
    mockProductReferenceRepository.findAllByConversationId.mockResolvedValue(
      [],
    );
    mockProductReferenceRepository.delete.mockResolvedValue(undefined);
    mockProductReferenceRepository.deleteAllByConversationId.mockResolvedValue(
      undefined,
    );
    mockProductReferenceRepository.replaceAll.mockResolvedValue(undefined);

    useCase = new ProductReferenceUseCase(
      mockConversationRepository as unknown as ConversationRepository,
      mockProductReferenceRepository as unknown as ProductReferenceRepository,
    );
  });

  describe('create', () => {
    it('should create and save an opaque product reference', async () => {
      // Create a reference for a valid product.
      const result = await useCase.create(
        conversationId,
        requester,
        'product-uuid-1',
        'catalog_search',
        0,
      );

      // Verify the generated reference is opaque and unpredictable in format.
      expect(result.reference).toMatch(/^prod_[a-f0-9]{32}$/);
      expect(result.conversationId).toBe(conversationId);
      expect(result.productId).toBe('product-uuid-1');
      expect(result.source).toBe('catalog_search');
      expect(result.position).toBe(0);

      // Ensure the reference is persisted.
      expect(mockProductReferenceRepository.save).toHaveBeenCalledWith(result);
    });

    it('should trim the product ID before saving', async () => {
      // Provide a product ID containing surrounding whitespace.
      const result = await useCase.create(
        conversationId,
        requester,
        '  product-uuid-1  ',
        'product_details',
      );

      // The stored identifier should be normalized.
      expect(result.productId).toBe('product-uuid-1');
    });

    it('should use zero as the default position', async () => {
      // Create a reference without explicitly providing a position.
      const result = await useCase.create(
        conversationId,
        requester,
        'product-uuid-1',
        'catalog_search',
      );

      expect(result.position).toBe(0);
    });

    it('should reject an empty product ID', async () => {
      // Empty product identifiers must never be stored.
      await expect(
        useCase.create(conversationId, requester, '   ', 'catalog_search'),
      ).rejects.toThrow('Product ID is required.');

      expect(mockProductReferenceRepository.save).not.toHaveBeenCalled();
    });

    it('should reject an invalid reference source', async () => {
      // Simulate an unsupported reference source.
      await expect(
        useCase.create(
          conversationId,
          requester,
          'product-uuid-1',
          'invalid_source' as never,
        ),
      ).rejects.toThrow('Invalid product reference source.');
    });

    it('should reject a negative reference position', async () => {
      // Negative positions are not valid display positions.
      await expect(
        useCase.create(
          conversationId,
          requester,
          'product-uuid-1',
          'catalog_search',
          -1,
        ),
      ).rejects.toThrow(
        'Product reference position must be a non-negative integer.',
      );
    });

    it('should reject a non-integer reference position', async () => {
      // Fractional positions must not be accepted.
      await expect(
        useCase.create(
          conversationId,
          requester,
          'product-uuid-1',
          'catalog_search',
          1.5,
        ),
      ).rejects.toThrow(
        'Product reference position must be a non-negative integer.',
      );
    });
  });

  describe('getByReference', () => {
    it('should return a reference belonging to the conversation', async () => {
      // Arrange an existing product reference.
      const existingReference = {
        reference: `prod_${'a'.repeat(32)}`,
        conversationId,
        productId: 'product-uuid-1',
        source: 'catalog_search',
        position: 0,
        createdAt: new Date(),
      };

      mockProductReferenceRepository.findByReference.mockResolvedValue(
        existingReference,
      );

      const result = await useCase.getByReference(
        conversationId,
        requester,
        existingReference.reference,
      );

      // Verify that the reference is retrieved within its conversation.
      expect(result).toBe(existingReference);
      expect(
        mockProductReferenceRepository.findByReference,
      ).toHaveBeenCalledWith(conversationId, existingReference.reference);
    });

    it('should reject an invalid reference format', async () => {
      // Invalid references must be rejected before repository lookup.
      await expect(
        useCase.getByReference(conversationId, requester, 'invalid-reference'),
      ).rejects.toThrow('A valid product reference is required.');

      expect(
        mockProductReferenceRepository.findByReference,
      ).not.toHaveBeenCalled();
    });

    it('should reject a reference that does not exist', async () => {
      // Simulate a reference that cannot be found in this conversation.
      mockProductReferenceRepository.findByReference.mockResolvedValue(null);

      await expect(
        useCase.getByReference(
          conversationId,
          requester,
          `prod_${'a'.repeat(32)}`,
        ),
      ).rejects.toThrow('Product reference not found.');
    });
  });

  describe('getAll', () => {
    it('should return all references belonging to a conversation', async () => {
      // Arrange multiple references stored for the conversation.
      const references = [
        {
          reference: `prod_${'a'.repeat(32)}`,
          productId: 'product-1',
        },
        {
          reference: `prod_${'b'.repeat(32)}`,
          productId: 'product-2',
        },
      ];

      mockProductReferenceRepository.findAllByConversationId.mockResolvedValue(
        references,
      );

      const result = await useCase.getAll(conversationId, requester);

      expect(result).toBe(references);
      expect(
        mockProductReferenceRepository.findAllByConversationId,
      ).toHaveBeenCalledWith(conversationId);
    });
  });

  describe('delete', () => {
    it('should delete an existing reference from its conversation', async () => {
      // Arrange an existing reference before deletion.
      const reference = `prod_${'a'.repeat(32)}`;

      mockProductReferenceRepository.findByReference.mockResolvedValue({
        reference,
        conversationId,
        productId: 'product-uuid-1',
      });

      await useCase.delete(conversationId, requester, reference);

      // Verify that only the requested reference is deleted.
      expect(mockProductReferenceRepository.delete).toHaveBeenCalledWith(
        conversationId,
        reference,
      );
    });

    it('should reject deletion when the reference does not exist', async () => {
      // A missing reference must not trigger a delete operation.
      await expect(
        useCase.delete(conversationId, requester, `prod_${'a'.repeat(32)}`),
      ).rejects.toThrow('Product reference not found.');

      expect(mockProductReferenceRepository.delete).not.toHaveBeenCalled();
    });
  });

  describe('deleteAll', () => {
    it('should delete all references belonging to a conversation', async () => {
      // Request removal of all references for the accessible conversation.
      await useCase.deleteAll(conversationId, requester);

      expect(
        mockProductReferenceRepository.deleteAllByConversationId,
      ).toHaveBeenCalledWith(conversationId);
    });
  });

  describe('replaceAll', () => {
    it('should replace all references with newly generated references', async () => {
      // Provide a new ordered list of product references.
      const inputs = [
        {
          productId: 'product-1',
          source: 'catalog_search' as const,
          position: 0,
        },
        {
          productId: 'product-2',
          source: 'product_details' as const,
          position: 1,
        },
      ];

      const result = await useCase.replaceAll(
        conversationId,
        requester,
        inputs,
      );

      // Verify that each reference is generated for the current conversation.
      expect(result).toHaveLength(2);
      expect(result[0].reference).toMatch(/^prod_[a-f0-9]{32}$/);
      expect(result[1].reference).toMatch(/^prod_[a-f0-9]{32}$/);
      expect(result[0].conversationId).toBe(conversationId);
      expect(result[1].conversationId).toBe(conversationId);

      // Verify that the complete replacement is delegated in one operation.
      expect(mockProductReferenceRepository.replaceAll).toHaveBeenCalledWith(
        conversationId,
        result,
      );
    });

    it('should reject a non-array input', async () => {
      // Invalid input types must not reach the repository.
      await expect(
        useCase.replaceAll(conversationId, requester, null as never),
      ).rejects.toThrow('Product references must be an array.');

      expect(mockProductReferenceRepository.replaceAll).not.toHaveBeenCalled();
    });

    it('should reject an invalid product ID', async () => {
      // Every replacement entry must contain a valid product identifier.
      await expect(
        useCase.replaceAll(conversationId, requester, [
          {
            productId: '  ',
            source: 'catalog_search',
            position: 0,
          },
        ]),
      ).rejects.toThrow('Invalid product ID.');
    });

    it('should reject an invalid reference source', async () => {
      // Unsupported sources must not be persisted.
      await expect(
        useCase.replaceAll(conversationId, requester, [
          {
            productId: 'product-1',
            source: 'invalid_source' as never,
            position: 0,
          },
        ]),
      ).rejects.toThrow('Invalid product reference source.');
    });

    it('should reject an invalid reference position', async () => {
      // Every replacement position must be a non-negative integer.
      await expect(
        useCase.replaceAll(conversationId, requester, [
          {
            productId: 'product-1',
            source: 'catalog_search',
            position: -1,
          },
        ]),
      ).rejects.toThrow('Invalid product reference position.');

      expect(mockProductReferenceRepository.replaceAll).not.toHaveBeenCalled();
    });
  });

  describe('conversation access', () => {
    it('should reject operations when the conversation does not exist', async () => {
      // Simulate a conversation identifier that cannot be found.
      mockConversationRepository.findById.mockResolvedValue(null);

      await expect(useCase.getAll(conversationId, requester)).rejects.toThrow(
        'Conversation not found.',
      );

      expect(
        mockProductReferenceRepository.findAllByConversationId,
      ).not.toHaveBeenCalled();
    });

    it('should reject operations when the requester does not own the conversation', async () => {
      // Simulate a failed ownership validation.
      mockConversation.assertAccessible.mockImplementation(() => {
        throw new Error('Conversation access denied.');
      });

      await expect(useCase.getAll(conversationId, requester)).rejects.toThrow(
        'Conversation access denied.',
      );

      expect(
        mockProductReferenceRepository.findAllByConversationId,
      ).not.toHaveBeenCalled();
    });

    it('should reject operations on inactive conversations', async () => {
      // Simulate a conversation that is closed or expired.
      mockConversation.assertActive.mockImplementation(() => {
        throw new Error('Conversation is not active.');
      });

      await expect(useCase.getAll(conversationId, requester)).rejects.toThrow(
        'Conversation is not active.',
      );

      expect(
        mockProductReferenceRepository.findAllByConversationId,
      ).not.toHaveBeenCalled();
    });

    it('should reject an empty conversation ID', async () => {
      // An empty conversation identifier must fail before repository access.
      await expect(useCase.getAll('   ', requester)).rejects.toThrow(
        'Conversation ID is required.',
      );

      expect(mockConversationRepository.findById).not.toHaveBeenCalled();
    });

    it('should reject an invalid requester identity', async () => {
      // Invalid requester identities must never pass ownership validation.
      await expect(
        useCase.getAll(conversationId, {
          id: '',
          type: 'user',
        } as ConversationOwner),
      ).rejects.toThrow('A valid requester identity is required.');

      expect(mockConversationRepository.findById).not.toHaveBeenCalled();
    });
  });
});
