import { RedisProductReferenceRepository } from '../redis-product-reference.repository';
import { RedisService } from '../../../../../../redis/redis.service';
import type {
  ConversationProductReference,
  ProductReferenceSource,
} from '../../../../domain/models/product-reference.model';

describe('RedisProductReferenceRepository', () => {
  let repository: RedisProductReferenceRepository;

  let redisService: {
    eval: jest.Mock;
    del: jest.Mock;
  };

  const conversationId = 'conversation-123';
  const reference = 'prod_1234567890abcdef1234567890abcdef';
  const productId = 'product-123';
  const createdAt = new Date('2026-12-21T10:00:00.000Z');

  const createReference = (
    overrides: Partial<ConversationProductReference> = {},
  ): ConversationProductReference => ({
    conversationId,
    reference,
    productId,
    source: 'catalog_search',
    position: 0,
    createdAt,
    ...overrides,
  });

  const serialize = (
    productReference: ConversationProductReference = createReference(),
  ): string => JSON.stringify(productReference);

  const expectedKey = `support-chat:product-references:{${conversationId}}`;

  beforeEach(() => {
    // Reset Redis mocks before each test to isolate repository operations.
    redisService = {
      eval: jest.fn().mockResolvedValue(1),
      del: jest.fn().mockResolvedValue(1),
    };

    repository = new RedisProductReferenceRepository(
      redisService as unknown as RedisService,
    );
  });

  describe('save', () => {
    it('should save a product reference in Redis', async () => {
      const productReference = createReference();

      await repository.save(productReference);

      // Verify the atomic hash update and expiration configuration.
      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('HSET'"),
        1,
        expectedKey,
        reference,
        serialize(productReference),
        24 * 60 * 60,
      );
    });

    it('should support the catalog_search source', async () => {
      const productReference = createReference({
        source: 'catalog_search',
      });

      await expect(repository.save(productReference)).resolves.toBeUndefined();
    });

    it('should support the product_details source', async () => {
      const productReference = createReference({
        source: 'product_details',
      });

      await expect(repository.save(productReference)).resolves.toBeUndefined();
    });

    it('should reject an empty conversation ID', async () => {
      const productReference = createReference({
        conversationId: '',
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      const productReference = createReference({
        conversationId: '   ',
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject an empty product reference', async () => {
      const productReference = createReference({
        reference: '',
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference must not be empty.',
      );
    });

    it('should reject a whitespace-only product reference', async () => {
      const productReference = createReference({
        reference: '   ',
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference must not be empty.',
      );
    });

    it('should reject an empty product ID', async () => {
      const productReference = createReference({
        productId: '',
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product ID must not be empty.',
      );
    });

    it('should reject a whitespace-only product ID', async () => {
      const productReference = createReference({
        productId: '   ',
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product ID must not be empty.',
      );
    });

    it('should reject an unsupported reference source', async () => {
      const productReference = createReference({
        source: 'unknown' as ProductReferenceSource,
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Invalid product reference source.',
      );
    });

    it('should reject a negative reference position', async () => {
      const productReference = createReference({
        position: -1,
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference position is invalid.',
      );
    });

    it('should reject a fractional reference position', async () => {
      const productReference = createReference({
        position: 1.5,
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference position is invalid.',
      );
    });

    it('should reject an unsafe reference position', async () => {
      const productReference = createReference({
        position: Number.MAX_SAFE_INTEGER + 1,
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference position is invalid.',
      );
    });

    it('should accept zero as a valid reference position', async () => {
      const productReference = createReference({
        position: 0,
      });

      await expect(repository.save(productReference)).resolves.toBeUndefined();
    });

    it('should reject an invalid creation date', async () => {
      const productReference = createReference({
        createdAt: new Date('invalid-date'),
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference creation date must be valid.',
      );
    });

    it('should reject a non-Date creation timestamp', async () => {
      const productReference = createReference({
        createdAt: '2026-12-21' as unknown as Date,
      });

      await expect(repository.save(productReference)).rejects.toThrow(
        'Product reference creation date must be valid.',
      );
    });

    it('should reject a non-string product reference', async () => {
      const productReference = createReference({
        reference: 123 as unknown as string,
      });

      await expect(repository.save(productReference)).rejects.toThrow();
    });

    it('should propagate Redis errors when saving a reference', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(repository.save(createReference())).rejects.toThrow(
        'Redis connection failed',
      );
    });

    it('should reject an unexpected Redis save result', async () => {
      redisService.eval.mockResolvedValueOnce(0);

      await expect(repository.save(createReference())).rejects.toThrow(
        'Failed to save product reference.',
      );
    });
  });

  describe('replaceAll', () => {
    it('should replace all product references atomically', async () => {
      const references = [
        createReference({ position: 0 }),
        createReference({
          reference: 'prod_abcdefabcdefabcdefabcdefabcdefab',
          productId: 'product-456',
          position: 1,
        }),
      ];

      // Redis must return the number of successfully replaced references.
      redisService.eval.mockResolvedValueOnce(references.length);

      await repository.replaceAll(conversationId, references);

      // Both keys must share the same Redis Cluster hash tag.
      const call = redisService.eval.mock.calls[0];

      expect(call[1]).toBe(2);
      expect(call[2]).toBe(expectedKey);
      expect(call[3]).toMatch(
        new RegExp(
          `^${expectedKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:replacement:[a-f0-9]{16}$`,
        ),
      );

      expect(call[4]).toBe(24 * 60 * 60);
      expect(call[5]).toBe(references[0].reference);
      expect(call[6]).toBe(serialize(references[0]));
      expect(call[7]).toBe(references[1].reference);
      expect(call[8]).toBe(serialize(references[1]));
    });

    it('should remove existing references when replacing with an empty array', async () => {
      redisService.eval.mockResolvedValueOnce(0);

      await expect(
        repository.replaceAll(conversationId, []),
      ).resolves.toBeUndefined();

      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining('return redis.call'),
        2,
        expectedKey,
        expect.stringContaining(`${expectedKey}:replacement:`),
        24 * 60 * 60,
      );
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.replaceAll('', [])).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a non-array references argument', async () => {
      await expect(
        repository.replaceAll(
          conversationId,
          null as unknown as ConversationProductReference[],
        ),
      ).rejects.toThrow('Product references must be an array.');

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a reference belonging to another conversation', async () => {
      const references = [
        createReference({
          conversationId: 'another-conversation',
        }),
      ];

      await expect(
        repository.replaceAll(conversationId, references),
      ).rejects.toThrow('Product reference belongs to another conversation.');

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject duplicate product references', async () => {
      const references = [
        createReference({ position: 0 }),
        createReference({ position: 1 }),
      ];

      await expect(
        repository.replaceAll(conversationId, references),
      ).rejects.toThrow('Duplicate product reference detected.');

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject invalid references before executing Redis operations', async () => {
      const references = [
        createReference({ position: 0 }),
        createReference({
          position: -1,
          reference: 'prod_invalid',
        }),
      ];

      await expect(
        repository.replaceAll(conversationId, references),
      ).rejects.toThrow('Product reference position is invalid.');

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject an unexpected replacement result', async () => {
      redisService.eval.mockResolvedValueOnce(99);

      await expect(
        repository.replaceAll(conversationId, [createReference()]),
      ).rejects.toThrow('Failed to replace conversation product references.');
    });

    it('should propagate Redis errors during replacement', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.replaceAll(conversationId, [createReference()]),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('findByReference', () => {
    it('should retrieve a product reference by its identifier', async () => {
      const productReference = createReference();

      redisService.eval.mockResolvedValueOnce(serialize(productReference));

      const result = await repository.findByReference(
        conversationId,
        reference,
      );

      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('HGET'"),
        1,
        expectedKey,
        reference,
      );

      expect(result).toEqual(productReference);
      expect(result?.createdAt).toBeInstanceOf(Date);
    });

    it('should return null when the reference does not exist', async () => {
      redisService.eval.mockResolvedValueOnce(null);

      const result = await repository.findByReference(
        conversationId,
        reference,
      );

      expect(result).toBeNull();
    });

    it('should return null when Redis returns a non-string value', async () => {
      redisService.eval.mockResolvedValueOnce(123);

      const result = await repository.findByReference(
        conversationId,
        reference,
      );

      expect(result).toBeNull();
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.findByReference('', reference)).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject an empty reference', async () => {
      await expect(
        repository.findByReference(conversationId, ''),
      ).rejects.toThrow('Product reference must not be empty.');

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject stored data with invalid JSON', async () => {
      redisService.eval.mockResolvedValueOnce('{invalid-json');

      await expect(
        repository.findByReference(conversationId, reference),
      ).rejects.toThrow('Stored product reference contains invalid JSON.');
    });

    it('should reject stored data with an invalid structure', async () => {
      redisService.eval.mockResolvedValueOnce('null');

      await expect(
        repository.findByReference(conversationId, reference),
      ).rejects.toThrow('Stored product reference has an invalid structure.');
    });

    it('should reject a stored reference with invalid product data', async () => {
      redisService.eval.mockResolvedValueOnce(
        JSON.stringify({
          ...createReference(),
          productId: '',
        }),
      );

      await expect(
        repository.findByReference(conversationId, reference),
      ).rejects.toThrow('Product ID must not be empty.');
    });

    it('should restore a legacy reference without a position field', async () => {
      const legacyReference = {
        ...createReference(),
      } as Record<string, unknown>;

      delete legacyReference.position;

      redisService.eval.mockResolvedValueOnce(JSON.stringify(legacyReference));

      const result = await repository.findByReference(
        conversationId,
        reference,
      );

      expect(result?.position).toBe(0);
    });

    it('should reject a stored reference belonging to another conversation', async () => {
      redisService.eval.mockResolvedValueOnce(
        serialize(
          createReference({
            conversationId: 'another-conversation',
          }),
        ),
      );

      await expect(
        repository.findByReference(conversationId, reference),
      ).rejects.toThrow(
        'Stored product reference belongs to another conversation.',
      );
    });

    it('should reject a stored reference that does not match its Redis key', async () => {
      redisService.eval.mockResolvedValueOnce(
        serialize(
          createReference({
            reference: 'prod_anotherreference123456789012345',
          }),
        ),
      );

      await expect(
        repository.findByReference(conversationId, reference),
      ).rejects.toThrow('Stored product reference does not match its key.');
    });

    it('should propagate Redis errors during lookup', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.findByReference(conversationId, reference),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('findAllByConversationId', () => {
    it('should retrieve all references belonging to a conversation', async () => {
      const references = [
        createReference({ position: 0 }),
        createReference({
          reference: 'prod_abcdefabcdefabcdefabcdefabcdefab',
          productId: 'product-456',
          position: 1,
        }),
      ];

      redisService.eval.mockResolvedValueOnce(
        references.map((item) => serialize(item)),
      );

      const result = await repository.findAllByConversationId(conversationId);

      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('HVALS'"),
        1,
        expectedKey,
      );

      expect(result).toHaveLength(2);
      expect(result[0].position).toBe(0);
      expect(result[1].position).toBe(1);
    });

    it('should return an empty array when no references exist', async () => {
      redisService.eval.mockResolvedValueOnce([]);

      const result = await repository.findAllByConversationId(conversationId);

      expect(result).toEqual([]);
    });

    it('should sort references by position', async () => {
      const references = [
        createReference({
          reference: 'prod_reference_b',
          position: 2,
        }),
        createReference({
          reference: 'prod_reference_a',
          position: 0,
        }),
        createReference({
          reference: 'prod_reference_c',
          position: 1,
        }),
      ];

      redisService.eval.mockResolvedValueOnce(
        references.map((item) => serialize(item)),
      );

      const result = await repository.findAllByConversationId(conversationId);

      expect(result.map((item) => item.position)).toEqual([0, 1, 2]);
    });

    it('should sort references by creation date when positions are equal', async () => {
      const references = [
        createReference({
          reference: 'prod_reference_b',
          position: 0,
          createdAt: new Date('2026-12-21T12:00:00.000Z'),
        }),
        createReference({
          reference: 'prod_reference_a',
          position: 0,
          createdAt: new Date('2026-12-21T10:00:00.000Z'),
        }),
      ];

      redisService.eval.mockResolvedValueOnce(
        references.map((item) => serialize(item)),
      );

      const result = await repository.findAllByConversationId(conversationId);

      expect(result.map((item) => item.reference)).toEqual([
        'prod_reference_a',
        'prod_reference_b',
      ]);
    });

    it('should sort references alphabetically when position and creation date are equal', async () => {
      const references = [
        createReference({
          reference: 'prod_reference_b',
          position: 0,
        }),
        createReference({
          reference: 'prod_reference_a',
          position: 0,
        }),
      ];

      redisService.eval.mockResolvedValueOnce(
        references.map((item) => serialize(item)),
      );

      const result = await repository.findAllByConversationId(conversationId);

      expect(result.map((item) => item.reference)).toEqual([
        'prod_reference_a',
        'prod_reference_b',
      ]);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.findAllByConversationId('')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject a non-array Redis response', async () => {
      redisService.eval.mockResolvedValueOnce('invalid');

      await expect(
        repository.findAllByConversationId(conversationId),
      ).rejects.toThrow('Failed to retrieve conversation product references.');
    });

    it('should reject a non-string Redis hash value', async () => {
      redisService.eval.mockResolvedValueOnce([123]);

      await expect(
        repository.findAllByConversationId(conversationId),
      ).rejects.toThrow('Stored product reference has an invalid Redis value.');
    });

    it('should reject a reference belonging to another conversation', async () => {
      redisService.eval.mockResolvedValueOnce([
        serialize(
          createReference({
            conversationId: 'another-conversation',
          }),
        ),
      ]);

      await expect(
        repository.findAllByConversationId(conversationId),
      ).rejects.toThrow(
        'Stored product reference belongs to another conversation.',
      );
    });

    it('should propagate Redis errors when retrieving all references', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.findAllByConversationId(conversationId),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('delete', () => {
    it('should delete a product reference from its conversation hash', async () => {
      await repository.delete(conversationId, reference);

      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('HDEL'"),
        1,
        expectedKey,
        reference,
      );
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.delete('', reference)).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should reject an empty product reference', async () => {
      await expect(repository.delete(conversationId, '')).rejects.toThrow(
        'Product reference must not be empty.',
      );

      expect(redisService.eval).not.toHaveBeenCalled();
    });

    it('should propagate Redis errors when deleting a reference', async () => {
      redisService.eval.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.delete(conversationId, reference),
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('deleteAllByConversationId', () => {
    it('should delete all references belonging to a conversation', async () => {
      await repository.deleteAllByConversationId(conversationId);

      expect(redisService.del).toHaveBeenCalledWith(expectedKey);
    });

    it('should reject an empty conversation ID', async () => {
      await expect(repository.deleteAllByConversationId('')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.del).not.toHaveBeenCalled();
    });

    it('should reject a whitespace-only conversation ID', async () => {
      await expect(repository.deleteAllByConversationId('   ')).rejects.toThrow(
        'Conversation ID must not be empty.',
      );

      expect(redisService.del).not.toHaveBeenCalled();
    });

    it('should propagate Redis errors when deleting all references', async () => {
      redisService.del.mockRejectedValueOnce(
        new Error('Redis connection failed'),
      );

      await expect(
        repository.deleteAllByConversationId(conversationId),
      ).rejects.toThrow('Redis connection failed');
    });
  });
});
