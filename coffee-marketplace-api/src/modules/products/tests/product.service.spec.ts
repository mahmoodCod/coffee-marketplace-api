import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { ProductService } from '../services/product.service';

import { SYSTEM_ROLES } from '../../../common/constants/system-roles.constant';

import type { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { ProductStatus } from '../enums';
import { Product } from '../entities/product.entity';
import { DataSource, EntityManager } from 'typeorm';

describe('ProductService', () => {
  let service: ProductService;

  /**
   * ------------------------------------------------------------------------
   * Mock Product Query Builder
   * ------------------------------------------------------------------------
   *
   * Provides a chainable query builder for support chat product queries.
   * ------------------------------------------------------------------------
   */
  const queryBuilder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };
  /**
   * ------------------------------------------------------------------------
   * Mock Product Repository
   * ------------------------------------------------------------------------
   *
   * Fake repository used to isolate service logic.
   * ------------------------------------------------------------------------
   */
  const productsRepository = {
    create: jest.fn(),

    save: jest.fn(),

    find: jest.fn(),

    findOne: jest.fn(),

    exists: jest.fn(),

    softRemove: jest.fn(),

    createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
  };

  /**
   * ------------------------------------------------------------------------
   * Mock Users Service
   * ------------------------------------------------------------------------
   *
   * Used for loading seller information.
   * ------------------------------------------------------------------------
   */
  const usersService = {
    findById: jest.fn(),
  };

  const inventoryService = {
    createForProduct: jest.fn(),
  };

  /**
   * ------------------------------------------------------------------------
   * Mock Transaction-Scoped Product Repository
   * ------------------------------------------------------------------------
   *
   * Simulates the repository provided by TypeORM inside a transaction.
   * ------------------------------------------------------------------------
   */
  const transactionProductRepository = {
    create: jest.fn(),
    save: jest.fn(),
  };

  /**
   * ------------------------------------------------------------------------
   * Mock Entity Manager
   * ------------------------------------------------------------------------
   *
   * Provides repositories bound to the current transaction.
   * ------------------------------------------------------------------------
   */
  const transactionManager = {
    getRepository: jest.fn().mockReturnValue(transactionProductRepository),
  };

  /**
   * ------------------------------------------------------------------------
   * Mock Data Source
   * ------------------------------------------------------------------------
   *
   * Executes transaction callbacks using the mocked EntityManager.
   * ------------------------------------------------------------------------
   */
  const dataSource = {
    transaction: jest.fn(
      async (callback: (manager: EntityManager) => Promise<unknown>) =>
        callback(transactionManager as unknown as EntityManager),
    ),
  };

  beforeEach(() => {
    jest.clearAllMocks();

    service = new ProductService(
      productsRepository as any,
      usersService as any,
      inventoryService as any,
      dataSource as unknown as DataSource,
    );

    transactionManager.getRepository.mockReturnValue(
      transactionProductRepository,
    );
  });

  /**
   * ------------------------------------------------------------------------
   * Fake Seller JWT Payload
   * ------------------------------------------------------------------------
   */
  const sellerPayload: JwtPayload = {
    sub: 'seller-id',

    phone: '989121234567',

    role: SYSTEM_ROLES.SELLER,
  };

  /**
   * ------------------------------------------------------------------------
   * Fake Customer JWT Payload
   * ------------------------------------------------------------------------
   */
  const customerPayload: JwtPayload = {
    sub: 'customer-id',

    phone: '989111111111',

    role: SYSTEM_ROLES.CUSTOMER,
  };

  /**
   * ------------------------------------------------------------------------
   * Fake Product Entity
   * ------------------------------------------------------------------------
   */
  const product = {
    id: 'product-id',

    title: 'Arabica Coffee',

    slug: 'arabica-coffee',

    price: 200000,

    seller: {
      id: 'seller-id',
    },

    createdAt: new Date(),

    updatedAt: new Date(),
  };

  /**
   * ------------------------------------------------------------------------
   * Service Definition
   * ------------------------------------------------------------------------
   */
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  /**
   * ------------------------------------------------------------------------
   * Support Chat Product Search Tests
   * ------------------------------------------------------------------------
   */
  describe('searchForSupportChat', () => {
    beforeEach(() => {
      queryBuilder.getMany.mockResolvedValue([]);
    });

    it('should return an empty array when the normalized query is empty', async () => {
      const result = await service.searchForSupportChat(
        'سلام لطفا محصولات فروشگاه را نشان دهید',
      );

      expect(result).toEqual([]);
      expect(productsRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('should normalize Persian and Arabic characters before searching', async () => {
      await service.searchForSupportChat('سلام قهوه‌ي كلمبيا؟');

      expect(productsRepository.createQueryBuilder).toHaveBeenCalledWith(
        'product',
      );

      const whereCall = queryBuilder.andWhere.mock.calls[0];

      expect(whereCall[1]).toEqual(
        expect.objectContaining({
          normalizedQuery: 'قهوه ی کلمبیا',
          searchTerm: '%قهوه ی کلمبیا%',
          similarityThreshold: 0.3,
          keyword0: '%قهوه%',
          keyword1: '%ی%',
          keyword2: '%کلمبیا%',
        }),
      );
    });

    it('should remove common conversational words from the search query', async () => {
      await service.searchForSupportChat(
        'سلام لطفا آیا قهوه عربیکا در فروشگاه دارید؟',
      );

      const whereCall = queryBuilder.andWhere.mock.calls[0];

      expect(whereCall[1].normalizedQuery).toBe('قهوه عربیکا');
      expect(whereCall[1].keyword0).toBe('%قهوه%');
      expect(whereCall[1].keyword1).toBe('%عربیکا%');
    });

    it('should search only active products', async () => {
      await service.searchForSupportChat('قهوه عربیکا');

      expect(queryBuilder.where).toHaveBeenCalledWith(
        'product.status = :status',
        {
          status: ProductStatus.ACTIVE,
        },
      );
    });

    it('should join product inventory information', async () => {
      await service.searchForSupportChat('قهوه عربیکا');

      expect(queryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'product.inventory',
        'inventory',
      );

      expect(queryBuilder.select).toHaveBeenCalledWith(
        expect.arrayContaining([
          'product.id',
          'product.title',
          'product.price',
          'inventory.id',
          'inventory.stock',
          'inventory.reservedStock',
        ]),
      );
    });

    it('should include title similarity and keyword matching conditions', async () => {
      await service.searchForSupportChat('قهوه عربیکا');

      const [condition, parameters] = queryBuilder.andWhere.mock.calls[0];

      expect(condition).toContain('product.title ILIKE :searchTerm');
      expect(condition).toContain(
        'similarity(product.title, :normalizedQuery)',
      );
      expect(condition).toContain('product.description ILIKE :keyword0');
      expect(condition).toContain('product.originCountry ILIKE :keyword0');

      expect(parameters).toEqual(
        expect.objectContaining({
          normalizedQuery: 'قهوه عربیکا',
          similarityThreshold: 0.3,
          keyword0: '%قهوه%',
          keyword1: '%عربیکا%',
        }),
      );
    });

    it('should prioritize relevant products and limit results to five', async () => {
      await service.searchForSupportChat('قهوه عربیکا');

      expect(queryBuilder.addSelect).toHaveBeenCalledWith(
        'similarity(product.title, :normalizedQuery)',
        'title_similarity',
      );

      expect(queryBuilder.orderBy).toHaveBeenCalledWith(
        'title_similarity',
        'DESC',
      );

      expect(queryBuilder.addOrderBy).toHaveBeenNthCalledWith(
        1,
        'product.recommended',
        'DESC',
      );

      expect(queryBuilder.addOrderBy).toHaveBeenNthCalledWith(
        2,
        'product.createdAt',
        'DESC',
      );

      expect(queryBuilder.take).toHaveBeenCalledWith(5);
    });

    it('should return products returned by the query builder', async () => {
      const products = [
        {
          id: 'product-1',
          title: 'قهوه عربیکا',
          inventory: {
            stock: 10,
            reservedStock: 2,
          },
        },
      ];

      queryBuilder.getMany.mockResolvedValue(products);

      const result = await service.searchForSupportChat('قهوه عربیکا');

      expect(result).toEqual(products);
      expect(queryBuilder.getMany).toHaveBeenCalledTimes(1);
    });

    it('should propagate query builder errors', async () => {
      queryBuilder.getMany.mockRejectedValue(
        new Error('Database connection failed'),
      );

      await expect(service.searchForSupportChat('قهوه عربیکا')).rejects.toThrow(
        'Database connection failed',
      );
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Find All Products For Support Chat Tests
   * ------------------------------------------------------------------------
   */
  describe('findAllForSupportChat', () => {
    it('should return active products with inventory information', async () => {
      const products = [
        {
          id: 'product-1',
          title: 'قهوه عربیکا',
          inventory: {
            stock: 10,
            reservedStock: 2,
          },
        },
      ];

      queryBuilder.getMany.mockResolvedValue(products);

      const consoleLogSpy = jest
        .spyOn(console, 'log')
        .mockImplementation(() => undefined);

      const result = await service.findAllForSupportChat();

      expect(result).toEqual(products);

      expect(productsRepository.createQueryBuilder).toHaveBeenCalledWith(
        'product',
      );

      expect(queryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'product.inventory',
        'inventory',
      );

      expect(queryBuilder.where).toHaveBeenCalledWith(
        'product.status = :status',
        {
          status: ProductStatus.ACTIVE,
        },
      );

      expect(queryBuilder.orderBy).toHaveBeenCalledWith(
        'product.recommended',
        'DESC',
      );

      expect(queryBuilder.addOrderBy).toHaveBeenCalledWith(
        'product.createdAt',
        'DESC',
      );

      expect(queryBuilder.getMany).toHaveBeenCalledTimes(1);

      consoleLogSpy.mockRestore();
    });

    it('should return an empty array when no active products exist', async () => {
      queryBuilder.getMany.mockResolvedValue([]);

      const consoleLogSpy = jest
        .spyOn(console, 'log')
        .mockImplementation(() => undefined);

      const result = await service.findAllForSupportChat();

      expect(result).toEqual([]);

      consoleLogSpy.mockRestore();
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Find Products By IDs For Support Chat Tests
   * ------------------------------------------------------------------------
   */
  describe('findProductsByIdsForSupportChat', () => {
    it('should return an empty array when no product IDs are provided', async () => {
      const result = await service.findProductsByIdsForSupportChat([]);

      expect(result).toEqual([]);
      expect(productsRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('should remove duplicate product IDs before querying', async () => {
      queryBuilder.getMany.mockResolvedValue([]);

      await service.findProductsByIdsForSupportChat([
        'product-1',
        'product-2',
        'product-1',
      ]);

      expect(queryBuilder.where).toHaveBeenCalledWith(
        'product.id IN (:...productIds)',
        {
          productIds: ['product-1', 'product-2'],
        },
      );
    });

    it('should retrieve only active products', async () => {
      queryBuilder.getMany.mockResolvedValue([]);

      await service.findProductsByIdsForSupportChat(['product-1', 'product-2']);

      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        'product.status = :status',
        {
          status: ProductStatus.ACTIVE,
        },
      );
    });

    it('should include inventory information in the query', async () => {
      queryBuilder.getMany.mockResolvedValue([]);

      await service.findProductsByIdsForSupportChat(['product-1']);

      expect(queryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'product.inventory',
        'inventory',
      );

      expect(queryBuilder.select).toHaveBeenCalledWith(
        expect.arrayContaining([
          'inventory.id',
          'inventory.stock',
          'inventory.reservedStock',
        ]),
      );
    });

    it('should preserve the requested product order', async () => {
      const firstProduct = {
        id: 'product-1',
        title: 'Arabica Coffee',
      };

      const secondProduct = {
        id: 'product-2',
        title: 'Robusta Coffee',
      };

      // Database results may arrive in a different order.
      queryBuilder.getMany.mockResolvedValue([secondProduct, firstProduct]);

      const result = await service.findProductsByIdsForSupportChat([
        'product-1',
        'product-2',
      ]);

      expect(result).toEqual([firstProduct, secondProduct]);
    });

    it('should exclude products that were not found', async () => {
      const existingProduct = {
        id: 'product-1',
        title: 'Arabica Coffee',
      };

      queryBuilder.getMany.mockResolvedValue([existingProduct]);

      const result = await service.findProductsByIdsForSupportChat([
        'product-1',
        'product-2',
      ]);

      expect(result).toEqual([existingProduct]);
    });

    it('should preserve order while removing duplicate requested IDs', async () => {
      const firstProduct = {
        id: 'product-1',
        title: 'Arabica Coffee',
      };

      const secondProduct = {
        id: 'product-2',
        title: 'Robusta Coffee',
      };

      queryBuilder.getMany.mockResolvedValue([secondProduct, firstProduct]);

      const result = await service.findProductsByIdsForSupportChat([
        'product-2',
        'product-1',
        'product-2',
      ]);

      expect(result).toEqual([secondProduct, firstProduct]);
    });

    it('should return an empty array when no matching products exist', async () => {
      queryBuilder.getMany.mockResolvedValue([]);

      const result = await service.findProductsByIdsForSupportChat([
        'missing-product',
      ]);

      expect(result).toEqual([]);
    });

    it('should propagate database query errors', async () => {
      queryBuilder.getMany.mockRejectedValue(
        new Error('Database connection failed'),
      );

      await expect(
        service.findProductsByIdsForSupportChat(['product-1']),
      ).rejects.toThrow('Database connection failed');
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Create Product Tests
   * ------------------------------------------------------------------------
   */
  describe('create', () => {
    it('should create product and initial inventory successfully within a transaction', async () => {
      // Arrange
      const dto = {
        title: 'Arabica Coffee',
        slug: 'arabica-coffee',
        price: 200000,
      };

      const seller = {
        id: 'seller-id',
        phone: '989121234567',
      };

      productsRepository.exists.mockResolvedValue(false);
      usersService.findById.mockResolvedValue(seller);

      transactionProductRepository.create.mockReturnValue(product);
      transactionProductRepository.save.mockResolvedValue(product);

      inventoryService.createForProduct.mockResolvedValue({
        id: 'inventory-id',
        stock: 0,
        reservedStock: 0,
      });

      // Act
      const result = await service.create(sellerPayload, dto as any);

      // Assert
      expect(productsRepository.exists).toHaveBeenCalledWith({
        where: {
          slug: dto.slug,
        },
      });

      expect(usersService.findById).toHaveBeenCalledWith(sellerPayload.sub);

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);

      expect(transactionManager.getRepository).toHaveBeenCalledWith(Product);

      expect(transactionProductRepository.create).toHaveBeenCalledWith({
        ...dto,
        seller,
        status: ProductStatus.DRAFT,
      });

      expect(transactionProductRepository.save).toHaveBeenCalledWith(product);

      expect(inventoryService.createForProduct).toHaveBeenCalledWith(
        product.id,
        0,
        transactionManager,
      );

      expect(result).toBe(product);
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject customer creating product
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Customers cannot create products.
     * ------------------------------------------------------------------------
     */
    it('should throw error when customer creates product', async () => {
      await expect(service.create(customerPayload, {} as any)).rejects.toThrow(
        ForbiddenException,
      );

      expect(productsRepository.create).not.toHaveBeenCalled();
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject duplicated slug
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Product slug must be unique.
     * ------------------------------------------------------------------------
     */
    it('should throw error when slug already exists', async () => {
      const dto = {
        title: 'Arabica Coffee',

        slug: 'arabica-coffee',

        price: 200000,
      };

      productsRepository.exists.mockResolvedValue(true);

      await expect(service.create(sellerPayload, dto as any)).rejects.toThrow();

      expect(productsRepository.create).not.toHaveBeenCalled();
    });

    it('should propagate inventory creation errors and reject the transaction', async () => {
      // Arrange
      const dto = {
        title: 'Arabica Coffee',
        slug: 'arabica-coffee',
        price: 200000,
      };

      const seller = {
        id: 'seller-id',
        phone: '989121234567',
      };

      const inventoryError = new Error('Inventory creation failed');

      productsRepository.exists.mockResolvedValue(false);
      usersService.findById.mockResolvedValue(seller);

      transactionProductRepository.create.mockReturnValue(product);
      transactionProductRepository.save.mockResolvedValue(product);

      inventoryService.createForProduct.mockRejectedValue(inventoryError);

      // Act & Assert
      await expect(service.create(sellerPayload, dto as any)).rejects.toThrow(
        inventoryError,
      );

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);

      expect(transactionProductRepository.save).toHaveBeenCalledWith(product);

      expect(inventoryService.createForProduct).toHaveBeenCalledWith(
        product.id,
        0,
        transactionManager,
      );
    });

    it('should not create inventory when product persistence fails', async () => {
      // Arrange
      const dto = {
        title: 'Arabica Coffee',
        slug: 'arabica-coffee',
        price: 200000,
      };

      const seller = {
        id: 'seller-id',
        phone: '989121234567',
      };

      const databaseError = new Error('Product persistence failed');

      productsRepository.exists.mockResolvedValue(false);
      usersService.findById.mockResolvedValue(seller);

      transactionProductRepository.create.mockReturnValue(product);
      transactionProductRepository.save.mockRejectedValue(databaseError);

      // Act & Assert
      await expect(service.create(sellerPayload, dto as any)).rejects.toThrow(
        databaseError,
      );

      expect(inventoryService.createForProduct).not.toHaveBeenCalled();
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Update Product Tests
   * ------------------------------------------------------------------------
   */
  describe('update', () => {
    /**
     * ------------------------------------------------------------------------
     * Should update product successfully
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Seller can update only own products.
     * ------------------------------------------------------------------------
     */
    it('should update product successfully', async () => {
      const dto = {
        title: 'Updated Arabica Coffee',

        price: 250000,
      };

      productsRepository.findOne.mockResolvedValue({
        ...product,
      });

      productsRepository.save.mockResolvedValue({
        ...product,

        ...dto,
      });

      const result = await service.update(
        'product-id',
        sellerPayload,
        dto as any,
      );

      expect(productsRepository.findOne).toHaveBeenCalled();

      expect(productsRepository.save).toHaveBeenCalled();

      expect(result.title).toBe(dto.title);
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject customer update
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Customers cannot update products.
     * ------------------------------------------------------------------------
     */
    it('should throw error when customer updates product', async () => {
      await expect(
        service.update('product-id', customerPayload, {} as any),
      ).rejects.toThrow(ForbiddenException);

      expect(productsRepository.findOne).not.toHaveBeenCalled();
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject updating another seller product
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Seller can manage only own products.
     * ------------------------------------------------------------------------
     */
    it('should throw error when seller does not own product', async () => {
      productsRepository.findOne.mockResolvedValue({
        ...product,

        seller: {
          id: 'another-seller-id',
        },
      });

      await expect(
        service.update('product-id', sellerPayload, {
          title: 'New title',
        } as any),
      ).rejects.toThrow(ForbiddenException);

      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject duplicated slug update
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Product slug must remain unique.
     * ------------------------------------------------------------------------
     */
    it('should throw error when updated slug already exists', async () => {
      productsRepository.findOne.mockResolvedValue(product);

      productsRepository.exists.mockResolvedValue(true);

      await expect(
        service.update('product-id', sellerPayload, {
          slug: 'existing-slug',
        } as any),
      ).rejects.toThrow();

      expect(productsRepository.save).not.toHaveBeenCalled();
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Soft Delete Product Tests
   * ------------------------------------------------------------------------
   */
  describe('softDelete', () => {
    /**
     * ------------------------------------------------------------------------
     * Should soft delete product successfully
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Seller can delete only own products.
     * ------------------------------------------------------------------------
     */
    it('should soft delete product successfully', async () => {
      productsRepository.findOne.mockResolvedValue(product);

      productsRepository.softRemove.mockResolvedValue(product);

      await service.softDelete('product-id', sellerPayload);

      expect(productsRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: 'product-id',
        },

        relations: {
          seller: true,
        },
      });

      expect(productsRepository.softRemove).toHaveBeenCalledWith(product);
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject customer delete
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Only sellers can delete products.
     * ------------------------------------------------------------------------
     */
    it('should throw error when customer deletes product', async () => {
      await expect(
        service.softDelete('product-id', customerPayload),
      ).rejects.toThrow(ForbiddenException);

      expect(productsRepository.findOne).not.toHaveBeenCalled();

      expect(productsRepository.softRemove).not.toHaveBeenCalled();
    });

    /**
     * ------------------------------------------------------------------------
     * Should reject deleting another seller product
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Seller cannot delete products
     * belonging to another seller.
     * ------------------------------------------------------------------------
     */
    it('should throw error when seller does not own product', async () => {
      productsRepository.findOne.mockResolvedValue({
        ...product,

        seller: {
          id: 'another-seller-id',
        },
      });

      await expect(
        service.softDelete('product-id', sellerPayload),
      ).rejects.toThrow(ForbiddenException);

      expect(productsRepository.softRemove).not.toHaveBeenCalled();
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Find Products Tests
   * ------------------------------------------------------------------------
   */
  describe('findAll', () => {
    /**
     * ------------------------------------------------------------------------
     * Should return active products
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Customers can see available products.
     * ------------------------------------------------------------------------
     */
    it('should return all active products', async () => {
      productsRepository.find.mockResolvedValue([product]);

      const result = await service.findAll();

      expect(productsRepository.find).toHaveBeenCalledWith({
        where: {
          status: ProductStatus.ACTIVE,
        },

        order: {
          createdAt: 'DESC',
        },
      });

      expect(result).toEqual([product]);
    });

    it('should return an empty array when no active products exist', async () => {
      // Arrange
      productsRepository.find.mockResolvedValue([]);

      // Act
      const result = await service.findAll();

      // Assert
      expect(result).toEqual([]);
      expect(productsRepository.find).toHaveBeenCalledWith({
        where: {
          status: ProductStatus.ACTIVE,
        },
        order: {
          createdAt: 'DESC',
        },
      });
    });

    it('should propagate repository errors', async () => {
      // Arrange
      const databaseError = new Error('Database connection failed');

      productsRepository.find.mockRejectedValue(databaseError);

      // Act & Assert
      await expect(service.findAll()).rejects.toThrow(databaseError);
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Find One Product Tests
   * ------------------------------------------------------------------------
   */
  describe('findOne', () => {
    const testProductId = '750e8400-e29b-41d4-a716-446655440000';
    const testSellerId = '850e8400-e29b-41d4-a716-446655440000';

    it('should return product details successfully', async () => {
      // Arrange
      const product = {
        id: testProductId,
        title: 'قهوه عربیکا',
        seller: {
          id: testSellerId,
        },
      } as Product;

      productsRepository.findOne.mockResolvedValue(product);

      // Act
      const result = await service.findOne(testProductId);

      // Assert
      expect(result).toBe(product);

      expect(productsRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: testProductId,
        },
        relations: {
          seller: true,
        },
      });
    });

    it('should throw NotFoundException when product does not exist', async () => {
      // Arrange
      productsRepository.findOne.mockResolvedValue(null);

      // Act & Assert
      await expect(service.findOne(testProductId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should propagate repository errors', async () => {
      // Arrange
      const databaseError = new Error('Database connection failed');

      productsRepository.findOne.mockRejectedValue(databaseError);

      // Act & Assert
      await expect(service.findOne(testProductId)).rejects.toThrow(
        databaseError,
      );
    });

    it('should return the exact product instance received from repository', async () => {
      // Arrange
      const product = {
        id: testProductId,
        title: 'قهوه روبوستا',
        seller: {
          id: testSellerId,
        },
      } as Product;

      productsRepository.findOne.mockResolvedValue(product);

      // Act
      const result = await service.findOne(testProductId);

      // Assert
      expect(result).toBe(product);
    });
  });

  describe('applyDiscountedPrice', () => {
    const testProductId = '750e8400-e29b-41d4-a716-446655440000';

    it('should apply discounted price successfully', async () => {
      // Arrange
      const product = {
        id: testProductId,
        price: 350000,
        seller: {
          id: '850e8400-e29b-41d4-a716-446655440000',
        },
      } as Product;

      productsRepository.findOne.mockResolvedValue(product);
      productsRepository.save.mockImplementation(
        async (entity) => entity as Product,
      );

      // Act
      await service.applyDiscountedPrice(testProductId, '280000');

      // Assert
      expect(product.price).toBe(280000);
      expect(productsRepository.save).toHaveBeenCalledWith(product);
    });

    it('should convert discounted price from string to number', async () => {
      // Arrange
      const product = {
        id: testProductId,
        price: 350000,
      } as Product;

      productsRepository.findOne.mockResolvedValue(product);

      // Act
      await service.applyDiscountedPrice(testProductId, '125000.50');

      // Assert
      expect(product.price).toBe(125000.5);
    });

    it('should throw NotFoundException when product does not exist', async () => {
      // Arrange
      productsRepository.findOne.mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.applyDiscountedPrice(testProductId, '280000'),
      ).rejects.toThrow(NotFoundException);

      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate repository save errors', async () => {
      // Arrange
      const product = {
        id: testProductId,
        price: 350000,
      } as Product;

      const databaseError = new Error('Database connection failed');

      productsRepository.findOne.mockResolvedValue(product);
      productsRepository.save.mockRejectedValue(databaseError);

      // Act & Assert
      await expect(
        service.applyDiscountedPrice(testProductId, '280000'),
      ).rejects.toThrow(databaseError);
    });

    it.each([
      ['empty string', ''],
      ['whitespace', '   '],
      ['invalid string', 'abc'],
      ['negative price', '-100'],
      ['NaN', 'NaN'],
      ['positive infinity', 'Infinity'],
      ['negative infinity', '-Infinity'],
    ])('should reject %s as an invalid discounted price', async (_, price) => {
      // Act & Assert
      await expect(
        service.applyDiscountedPrice(testProductId, price),
      ).rejects.toThrow(BadRequestException);

      // Invalid prices must be rejected before accessing the repository.
      expect(productsRepository.findOne).not.toHaveBeenCalled();
      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    it('should allow a zero discounted price', async () => {
      const product = {
        id: testProductId,
        price: 100000,
      } as Product;

      productsRepository.findOne.mockResolvedValue(product);
      productsRepository.save.mockResolvedValue(product);

      await service.applyDiscountedPrice(testProductId, '0');

      expect(product.price).toBe(0);
      expect(productsRepository.save).toHaveBeenCalledWith(product);
    });
  });

  describe('increaseSoldCount', () => {
    const testProductId = '750e8400-e29b-41d4-a716-446655440000';

    it('should increase product sold count successfully', async () => {
      // Arrange
      const product = {
        id: testProductId,
        soldCount: 10,
      } as Product;

      productsRepository.findOne.mockResolvedValue(product);
      productsRepository.save.mockImplementation(
        async (entity) => entity as Product,
      );

      // Act
      const result = await service.increaseSoldCount(testProductId, 3);

      // Assert
      expect(product.soldCount).toBe(13);
      expect(result).toBe(product);
      expect(productsRepository.save).toHaveBeenCalledWith(product);
    });

    it('should reject zero quantity', async () => {
      // Act & Assert
      await expect(service.increaseSoldCount(testProductId, 0)).rejects.toThrow(
        BadRequestException,
      );

      expect(productsRepository.findOne).not.toHaveBeenCalled();
      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    it('should reject negative quantity', async () => {
      // Act & Assert
      await expect(
        service.increaseSoldCount(testProductId, -2),
      ).rejects.toThrow(BadRequestException);

      expect(productsRepository.findOne).not.toHaveBeenCalled();
      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when product does not exist', async () => {
      // Arrange
      productsRepository.findOne.mockResolvedValue(null);

      // Act & Assert
      await expect(service.increaseSoldCount(testProductId, 2)).rejects.toThrow(
        NotFoundException,
      );

      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate repository save errors', async () => {
      // Arrange
      const product = {
        id: testProductId,
        soldCount: 10,
      } as Product;

      const databaseError = new Error('Database connection failed');

      productsRepository.findOne.mockResolvedValue(product);
      productsRepository.save.mockRejectedValue(databaseError);

      // Act & Assert
      await expect(service.increaseSoldCount(testProductId, 2)).rejects.toThrow(
        databaseError,
      );
    });

    it('should preserve the original sold count when product lookup fails', async () => {
      // Arrange
      productsRepository.findOne.mockResolvedValue(null);

      // Act & Assert
      await expect(service.increaseSoldCount(testProductId, 5)).rejects.toThrow(
        NotFoundException,
      );

      expect(productsRepository.save).not.toHaveBeenCalled();
    });

    it.each([
      ['negative quantity', -1],
      ['fractional quantity', 1.5],
      ['NaN quantity', NaN],
      ['positive infinity', Infinity],
      ['negative infinity', -Infinity],
      ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
    ])('should reject %s', async (_description, quantity) => {
      // Act & Assert
      await expect(
        service.increaseSoldCount(testProductId, quantity),
      ).rejects.toThrow(BadRequestException);

      expect(productsRepository.findOne).not.toHaveBeenCalled();
      expect(productsRepository.save).not.toHaveBeenCalled();
    });
  });

  /**
   * ------------------------------------------------------------------------
   * Find Seller Products Tests
   * ------------------------------------------------------------------------
   */
  describe('findSellerProducts', () => {
    /**
     * ------------------------------------------------------------------------
     * Should return seller products
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Seller dashboard only shows
     * products owned by seller.
     * ------------------------------------------------------------------------
     */
    it('should return seller products', async () => {
      productsRepository.find.mockResolvedValue([product]);

      const result = await service.findSellerProducts('seller-id');

      expect(productsRepository.find).toHaveBeenCalledWith({
        where: {
          seller: {
            id: 'seller-id',
          },
        },

        order: {
          createdAt: 'DESC',
        },
      });

      expect(result).toEqual([product]);
    });

    it('should return an empty array when seller has no products', async () => {
      // Arrange
      productsRepository.find.mockResolvedValue([]);

      // Act
      const result = await service.findSellerProducts(
        '850e8400-e29b-41d4-a716-446655440000',
      );

      // Assert
      expect(result).toEqual([]);
    });

    it('should filter products by seller ID', async () => {
      // Arrange
      const testSellerId = '850e8400-e29b-41d4-a716-446655440000';

      productsRepository.find.mockResolvedValue([]);

      // Act
      await service.findSellerProducts(testSellerId);

      // Assert
      expect(productsRepository.find).toHaveBeenCalledWith({
        where: {
          seller: {
            id: testSellerId,
          },
        },
        order: {
          createdAt: 'DESC',
        },
      });
    });

    it('should propagate repository errors', async () => {
      // Arrange
      const databaseError = new Error('Database connection failed');

      productsRepository.find.mockRejectedValue(databaseError);

      // Act & Assert
      await expect(
        service.findSellerProducts('850e8400-e29b-41d4-a716-446655440000'),
      ).rejects.toThrow(databaseError);
    });

    describe('findAllAdmin', () => {
      it('should return all products regardless of status', async () => {
        // Arrange
        const products = [
          { id: 'product-1', status: ProductStatus.ACTIVE },
          { id: 'product-2', status: ProductStatus.DRAFT },
          { id: 'product-3', status: ProductStatus.ARCHIVED },
        ] as Product[];

        productsRepository.find.mockResolvedValue(products);

        // Act
        const result = await service.findAllAdmin();

        // Assert
        expect(result).toBe(products);

        expect(productsRepository.find).toHaveBeenCalledWith({
          order: {
            createdAt: 'DESC',
          },
        });
      });

      it('should return an empty array when no products exist', async () => {
        // Arrange
        productsRepository.find.mockResolvedValue([]);

        // Act
        const result = await service.findAllAdmin();

        // Assert
        expect(result).toEqual([]);
      });

      it('should propagate repository errors', async () => {
        // Arrange
        const databaseError = new Error('Database connection failed');

        productsRepository.find.mockRejectedValue(databaseError);

        // Act & Assert
        await expect(service.findAllAdmin()).rejects.toThrow(databaseError);
      });
    });

    describe('adminUpdate', () => {
      const testProductId = '750e8400-e29b-41d4-a716-446655440000';

      it('should update product title successfully', async () => {
        // Arrange
        const product = {
          id: testProductId,
          title: 'Old title',
          description: 'Original description',
          price: 350000,
        } as Product;

        productsRepository.findOne.mockResolvedValue(product);
        productsRepository.save.mockImplementation(
          async (entity) => entity as Product,
        );

        // Act
        const result = await service.adminUpdate(testProductId, {
          title: 'New title',
        });

        // Assert
        expect(product.title).toBe('New title');
        expect(product.description).toBe('Original description');
        expect(product.price).toBe(350000);
        expect(result).toBe(product);

        expect(productsRepository.findOne).toHaveBeenCalledWith({
          where: { id: testProductId },
        });
        expect(productsRepository.save).toHaveBeenCalledWith(product);
      });

      it('should update all supported fields', async () => {
        // Arrange
        const product = {
          id: testProductId,
          title: 'Old title',
          description: 'Old description',
          price: 350000,
        } as Product;

        productsRepository.findOne.mockResolvedValue(product);

        // Act
        const result = await service.adminUpdate(testProductId, {
          title: 'New title',
          description: 'New description',
          price: 280000,
        });

        // Assert
        expect(result.title).toBe('New title');
        expect(result.description).toBe('New description');
        expect(result.price).toBe(280000);
        expect(productsRepository.save).toHaveBeenCalledWith(product);
      });

      it('should preserve existing values when optional fields are omitted', async () => {
        // Arrange
        const product = {
          id: testProductId,
          title: 'Original title',
          description: 'Original description',
          price: 350000,
        } as Product;

        productsRepository.findOne.mockResolvedValue(product);

        // Act
        await service.adminUpdate(testProductId, {});

        // Assert
        expect(product.title).toBe('Original title');
        expect(product.description).toBe('Original description');
        expect(product.price).toBe(350000);
        expect(productsRepository.save).toHaveBeenCalledWith(product);
      });

      it('should throw NotFoundException when product does not exist', async () => {
        // Arrange
        productsRepository.findOne.mockResolvedValue(null);

        // Act & Assert
        await expect(
          service.adminUpdate(testProductId, {
            title: 'New title',
          }),
        ).rejects.toThrow(NotFoundException);

        expect(productsRepository.save).not.toHaveBeenCalled();
      });

      it('should propagate repository save errors', async () => {
        // Arrange
        const product = {
          id: testProductId,
          title: 'Old title',
          description: 'Old description',
          price: 350000,
        } as Product;

        const databaseError = new Error('Database connection failed');

        productsRepository.findOne.mockResolvedValue(product);
        productsRepository.save.mockRejectedValue(databaseError);

        // Act & Assert
        await expect(
          service.adminUpdate(testProductId, {
            title: 'New title',
          }),
        ).rejects.toThrow(databaseError);
      });
    });

    describe('adminDelete', () => {
      const testProductId = '750e8400-e29b-41d4-a716-446655440000';

      it('should soft delete product successfully', async () => {
        // Arrange
        const product = {
          id: testProductId,
          title: 'قهوه عربیکا',
        } as Product;

        productsRepository.findOne.mockResolvedValue(product);
        productsRepository.softRemove.mockResolvedValue(product);

        // Act
        const result = await service.adminDelete(testProductId);

        // Assert
        expect(result).toBe(product);

        expect(productsRepository.findOne).toHaveBeenCalledWith({
          where: { id: testProductId },
        });

        expect(productsRepository.softRemove).toHaveBeenCalledWith(product);
      });

      it('should throw NotFoundException when product does not exist', async () => {
        // Arrange
        productsRepository.findOne.mockResolvedValue(null);

        // Act & Assert
        await expect(service.adminDelete(testProductId)).rejects.toThrow(
          NotFoundException,
        );

        expect(productsRepository.softRemove).not.toHaveBeenCalled();
      });

      it('should propagate repository soft delete errors', async () => {
        // Arrange
        const product = {
          id: testProductId,
          title: 'قهوه عربیکا',
        } as Product;

        const databaseError = new Error('Database connection failed');

        productsRepository.findOne.mockResolvedValue(product);
        productsRepository.softRemove.mockRejectedValue(databaseError);

        // Act & Assert
        await expect(service.adminDelete(testProductId)).rejects.toThrow(
          databaseError,
        );
      });
    });
  });
});
