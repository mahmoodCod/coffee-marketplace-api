import { Test } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { EntityManager, Repository } from 'typeorm';

import { InventoryService } from '../services/inventory.service';

import { Inventory } from '../entities/inventory.entity';

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Product } from 'src/modules/products/entities/product.entity';
import { UpdateInventoryDto } from '../dto';

describe('InventoryService', () => {
  let service: InventoryService;

  let productRepository: jest.Mocked<Partial<Repository<Product>>>;

  let inventoriesRepository: jest.Mocked<Partial<Repository<Inventory>>>;

  beforeEach(async () => {
    inventoriesRepository = {
      /**
       * Mock findOne method.
       *
       * Used for:
       *
       * - findByProductId()
       * - getOrCreateInventory()
       */
      findOne: jest.fn(),

      /**
       * Mock create method.
       */
      create: jest.fn(),

      /**
       * Mock save method.
       *
       * Used for:
       *
       * - updateInventory()
       * - createForProduct()
       */
      save: jest.fn(),
    };

    productRepository = {
      findOne: jest.fn(),
    };

    const module = await Test.createTestingModule({
      providers: [
        InventoryService,

        {
          provide: getRepositoryToken(Inventory),
          useValue: inventoriesRepository,
        },

        {
          provide: getRepositoryToken(Product),
          useValue: productRepository,
        },
      ],
    }).compile();

    service = module.get<InventoryService>(InventoryService);
  });

  /**
   * ------------------------------------------------------------------------
   * createForProduct Tests
   * ------------------------------------------------------------------------
   */
  describe('createForProduct', () => {
    const productId = 'product-id';

    const createdInventory = {
      id: 'inventory-id',
      product: { id: productId },
      stock: 10,
      reservedStock: 0,
    } as Inventory;

    it('should create inventory with default stock when no manager is provided', async () => {
      inventoriesRepository.findOne!.mockResolvedValue(null);
      inventoriesRepository.create!.mockReturnValue(createdInventory);
      inventoriesRepository.save!.mockResolvedValue(createdInventory);

      const result = await service.createForProduct(productId);

      expect(inventoriesRepository.findOne).toHaveBeenCalledWith({
        where: {
          product: { id: productId },
        },
      });

      expect(inventoriesRepository.create).toHaveBeenCalledWith({
        product: { id: productId },
        stock: 0,
        reservedStock: 0,
      });

      expect(inventoriesRepository.save).toHaveBeenCalledWith(createdInventory);

      expect(result).toEqual(createdInventory);
    });

    it('should create inventory using the transaction-scoped repository', async () => {
      const transactionRepository = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockReturnValue(createdInventory),
        save: jest.fn().mockResolvedValue(createdInventory),
      };

      const manager = {
        getRepository: jest.fn().mockReturnValue(transactionRepository),
      } as unknown as EntityManager;

      const result = await service.createForProduct(productId, 10, manager);

      expect(manager.getRepository).toHaveBeenCalledWith(Inventory);

      expect(transactionRepository.findOne).toHaveBeenCalledWith({
        where: {
          product: { id: productId },
        },
      });

      expect(transactionRepository.create).toHaveBeenCalledWith({
        product: { id: productId },
        stock: 10,
        reservedStock: 0,
      });

      expect(transactionRepository.save).toHaveBeenCalledWith(createdInventory);

      expect(inventoriesRepository.findOne).not.toHaveBeenCalled();
      expect(inventoriesRepository.create).not.toHaveBeenCalled();
      expect(inventoriesRepository.save).not.toHaveBeenCalled();

      expect(result).toEqual(createdInventory);
    });

    it('should return existing inventory without creating a duplicate', async () => {
      inventoriesRepository.findOne!.mockResolvedValue(createdInventory);

      const result = await service.createForProduct(productId, 20);

      expect(result).toEqual(createdInventory);
      expect(inventoriesRepository.create).not.toHaveBeenCalled();
      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    it.each([-1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'should reject invalid initial stock: %s',
      async (stock) => {
        await expect(
          service.createForProduct(productId, stock),
        ).rejects.toThrow(BadRequestException);

        expect(inventoriesRepository.findOne).not.toHaveBeenCalled();
        expect(inventoriesRepository.create).not.toHaveBeenCalled();
        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      },
    );

    it('should propagate repository lookup errors', async () => {
      const databaseError = new Error('Database lookup failed');

      inventoriesRepository.findOne!.mockRejectedValue(databaseError);

      await expect(service.createForProduct(productId, 10)).rejects.toThrow(
        databaseError,
      );

      expect(inventoriesRepository.create).not.toHaveBeenCalled();
      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate repository save errors', async () => {
      const databaseError = new Error('Inventory save failed');

      inventoriesRepository.findOne!.mockResolvedValue(null);
      inventoriesRepository.create!.mockReturnValue(createdInventory);
      inventoriesRepository.save!.mockRejectedValue(databaseError);

      await expect(service.createForProduct(productId, 10)).rejects.toThrow(
        databaseError,
      );

      expect(inventoriesRepository.save).toHaveBeenCalledWith(createdInventory);
    });
  });

  /**
   * ------------------------------------------------------------------------
   * findByProductId Tests
   * ------------------------------------------------------------------------
   */
  describe('findByProductId', () => {
    /**
     * ------------------------------------------------------------------------
     * Should return inventory by product id
     * ------------------------------------------------------------------------
     *
     * Service Responsibility:
     *
     * - Search inventory using product id
     * - Return inventory entity
     *
     * ------------------------------------------------------------------------
     */
    it('should return inventory when product inventory exists', async () => {
      const inventory = {
        id: 'inventory-id',

        stock: 100,

        reservedStock: 10,

        product: {
          id: 'product-id',
        },
      };

      inventoriesRepository.findOne.mockResolvedValue(inventory);

      const result = await service.findByProductId('product-id');

      expect(inventoriesRepository.findOne).toHaveBeenCalledWith({
        where: {
          product: {
            id: 'product-id',
          },
        },

        relations: {
          product: true,
        },
      });

      expect(result).toEqual(inventory);
    });

    /**
     * ------------------------------------------------------------------------
     * Should throw error when inventory does not exist
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * - Every product should have inventory.
     *
     * ------------------------------------------------------------------------
     */
    it('should throw NotFoundException when inventory does not exist', async () => {
      inventoriesRepository.findOne.mockResolvedValue(null);

      await expect(
        service.findByProductId('invalid-product-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate repository lookup errors', async () => {
      const databaseError = new Error('Inventory lookup failed');

      inventoriesRepository.findOne!.mockRejectedValue(databaseError);

      await expect(service.findByProductId('product-id')).rejects.toThrow(
        databaseError,
      );
    });
  });

  /**
   * ------------------------------------------------------------------------
   * updateInventory Tests
   * ------------------------------------------------------------------------
   */
  describe('updateInventory', () => {
    /**
     * ------------------------------------------------------------------------
     * Should update stock successfully
     * ------------------------------------------------------------------------
     *
     * Scenario:
     *
     * Current stock: 50
     * New stock: 100
     *
     * Expected:
     *
     * Inventory should be saved with new stock value.
     * ------------------------------------------------------------------------
     */
    it('should update stock successfully', async () => {
      const inventory = {
        id: 'inventory-id',

        stock: 50,

        reservedStock: 10,

        product: {
          id: 'product-id',
        },

        createdAt: new Date(),

        updatedAt: new Date(),
      };

      jest
        .spyOn(
          service,

          'findByProductId',
        )
        .mockResolvedValue(inventory as Inventory);

      inventoriesRepository.findOne.mockResolvedValue(inventory as Inventory);

      inventoriesRepository.save.mockResolvedValue({
        ...inventory,

        stock: 100,
      });

      const result = await service.updateInventory(
        'product-id',

        {
          stock: 100,
        },
      );

      expect(inventoriesRepository.save).toHaveBeenCalled();

      expect(result.stock).toBe(100);
    });

    /**
     * ------------------------------------------------------------------------
     * Should update reserved stock
     * ------------------------------------------------------------------------
     *
     * Scenario:
     *
     * Stock: 100
     * Reserved stock: 20
     *
     * Expected:
     *
     * Reserved stock should be updated.
     * ------------------------------------------------------------------------
     */
    it('should update reserved stock successfully', async () => {
      const inventory = {
        id: 'inventory-id',

        stock: 100,

        reservedStock: 5,

        product: {
          id: 'product-id',
        },

        createdAt: new Date(),

        updatedAt: new Date(),
      };

      jest
        .spyOn(
          service,

          'findByProductId',
        )
        .mockResolvedValue(inventory as Inventory);

      inventoriesRepository.findOne.mockResolvedValue(inventory as Inventory);

      inventoriesRepository.save.mockResolvedValue({
        ...inventory,

        reservedStock: 20,
      });

      const result = await service.updateInventory(
        'product-id',

        {
          reservedStock: 20,
        },
      );

      expect(result.reservedStock).toBe(20);
    });

    it('should throw error when update dto is empty', async () => {
      await expect(service.updateInventory('product-id', {})).rejects.toThrow(
        BadRequestException,
      );

      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    /**
     * ------------------------------------------------------------------------
     * Should prevent invalid reserved stock
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Reserved stock cannot exceed total stock.
     *
     * Example:
     *
     * stock = 10
     * reservedStock = 20 ❌
     *
     * ------------------------------------------------------------------------
     */
    it('should throw error when reserved stock exceeds stock', async () => {
      const inventory = {
        id: 'inventory-id',

        stock: 10,

        reservedStock: 5,

        product: {
          id: 'product-id',
        },
      };

      jest
        .spyOn(
          service,

          'findByProductId',
        )
        .mockResolvedValue(inventory as Inventory);

      inventoriesRepository.findOne.mockResolvedValue(inventory as Inventory);

      await expect(
        service.updateInventory(
          'product-id',

          {
            reservedStock: 20,
          },
        ),
      ).rejects.toThrow();
    });

    it('should propagate repository save errors', async () => {
      const databaseError = new Error('Inventory update failed');

      const inventory = {
        id: 'inventory-id',
        stock: 50,
        reservedStock: 10,
        product: { id: 'product-id' },
      } as Inventory;

      inventoriesRepository.findOne!.mockResolvedValue(inventory);
      inventoriesRepository.save!.mockRejectedValue(databaseError);

      await expect(
        service.updateInventory('product-id', { stock: 100 }),
      ).rejects.toThrow(databaseError);

      expect(inventoriesRepository.save).toHaveBeenCalledWith(inventory);
    });

    it('should create inventory when it does not exist and then update it', async () => {
      const productId = 'product-id';

      const inventory = {
        id: 'inventory-id',
        stock: 0,
        reservedStock: 0,
        product: { id: productId },
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      } as Inventory;

      // Both inventory lookups return null before initial creation.
      inventoriesRepository.findOne!.mockResolvedValue(null);

      inventoriesRepository.create!.mockReturnValue(inventory);

      // The first save creates the initial inventory.
      // The second save persists the requested stock update.
      inventoriesRepository.save!.mockImplementation(
        async (entity) => entity as Inventory,
      );

      const result = await service.updateInventory(productId, {
        stock: 25,
      });

      expect(inventoriesRepository.findOne).toHaveBeenCalledTimes(2);

      expect(inventoriesRepository.create).toHaveBeenCalledWith({
        product: { id: productId },
        stock: 0,
        reservedStock: 0,
      });

      expect(inventoriesRepository.save).toHaveBeenCalledTimes(2);

      expect(result).toEqual({
        id: 'inventory-id',
        productId,
        stock: 25,
        reservedStock: 0,
        createdAt: inventory.createdAt,
        updatedAt: inventory.updatedAt,
      });
    });

    it('should not create inventory when update validation fails', async () => {
      const inventory = {
        id: 'inventory-id',
        stock: 10,
        reservedStock: 5,
        product: { id: 'product-id' },
      } as Inventory;

      inventoriesRepository.findOne!.mockResolvedValue(inventory);

      await expect(
        service.updateInventory('product-id', {
          reservedStock: 20,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(inventoriesRepository.create).not.toHaveBeenCalled();
      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });
  });

  /**
   * ------------------------------------------------------------------------
   * getPublicInventory Tests
   * ------------------------------------------------------------------------
   */
  describe('getPublicInventory', () => {
    /**
     * ------------------------------------------------------------------------
     * Should return public inventory response
     * ------------------------------------------------------------------------
     *
     * Scenario:
     *
     * Product has inventory.
     *
     * Expected:
     *
     * Service should map entity data
     * into InventoryResponseDto.
     * ------------------------------------------------------------------------
     */
    it('should return public inventory response successfully', async () => {
      const inventory = {
        id: 'inventory-id',

        stock: 100,

        reservedStock: 20,

        product: {
          id: 'product-id',
        },

        createdAt: new Date('2026-01-01'),

        updatedAt: new Date('2026-01-02'),
      };

      jest
        .spyOn(
          service,

          'findByProductId',
        )
        .mockResolvedValue(inventory as Inventory);

      const result = await service.getPublicInventory('product-id');

      expect(result).toEqual({
        id: 'inventory-id',

        productId: 'product-id',

        stock: 100,

        reservedStock: 20,

        createdAt: inventory.createdAt,

        updatedAt: inventory.updatedAt,
      });
    });

    /**
     * ------------------------------------------------------------------------
     * Should throw error when product inventory is missing
     * ------------------------------------------------------------------------
     *
     * Business Rule:
     *
     * Product inventory must exist.
     *
     * ------------------------------------------------------------------------
     */
    it('should throw NotFoundException when inventory does not exist', async () => {
      jest
        .spyOn(
          service,

          'findByProductId',
        )
        .mockRejectedValue(new NotFoundException());

      await expect(
        service.getPublicInventory('invalid-product-id'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateSellerInventory - ownership', () => {
    /**
     * ----------------------------------------------------------------------
     * Should prevent seller from updating another seller's product
     * ----------------------------------------------------------------------
     *
     * Business Rule:
     *
     * - A seller can only manage their own products.
     * - A seller must not be able to modify another
     *   seller's inventory.
     *
     * Expected:
     *
     * - Product ownership validation fails.
     * - ForbiddenException is thrown.
     * - Inventory must not be updated.
     * ----------------------------------------------------------------------
     */
    it('should throw ForbiddenException when seller does not own the product', async () => {
      const productId = 'product-id';

      const sellerId = 'seller-id';

      /**
       * Simulate a product that does not belong
       * to the authenticated seller.
       *
       * The service searches using both:
       *
       * - productId
       * - sellerId
       *
       * Returning null means the seller does not
       * have permission to manage this product.
       */
      productRepository.findOne.mockResolvedValue(null);

      const updateDto: UpdateInventoryDto = {
        stock: 100,
      };

      /**
       * Verify that the service rejects
       * the unauthorized inventory update.
       */
      await expect(
        service.updateSellerInventory(productId, sellerId, updateDto),
      ).rejects.toThrow(ForbiddenException);

      /**
       * Inventory must not be saved when
       * ownership validation fails.
       */
      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    it('should update seller inventory successfully', async () => {
      const productId = 'product-id';
      const sellerId = 'seller-id';

      const inventory = {
        id: 'inventory-id',
        stock: 50,
        reservedStock: 10,
        product: { id: productId },
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      } as Inventory;

      productRepository.findOne!.mockResolvedValue({
        id: productId,
        seller: { id: sellerId },
      } as Product);

      inventoriesRepository.findOne!.mockResolvedValue(inventory);

      inventoriesRepository.save!.mockImplementation(
        async (entity) =>
          ({
            ...entity,
          }) as Inventory,
      );

      const result = await service.updateSellerInventory(productId, sellerId, {
        stock: 100,
      });

      expect(productRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: productId,
          seller: { id: sellerId },
        },
      });

      expect(inventoriesRepository.save).toHaveBeenCalledWith(inventory);

      expect(result).toEqual({
        id: 'inventory-id',
        productId,
        stock: 100,
        reservedStock: 10,
        createdAt: inventory.createdAt,
        updatedAt: inventory.updatedAt,
      });
    });

    it('should create inventory when seller product has no inventory', async () => {
      const productId = 'product-id';
      const sellerId = 'seller-id';

      const inventory = {
        id: 'inventory-id',
        stock: 0,
        reservedStock: 0,
        product: { id: productId },
        createdAt: new Date(),
        updatedAt: new Date(),
      } as Inventory;

      productRepository.findOne!.mockResolvedValue({
        id: productId,
        seller: { id: sellerId },
      } as Product);

      inventoriesRepository.findOne!.mockResolvedValue(null);

      inventoriesRepository.create!.mockReturnValue(inventory);
      inventoriesRepository.save!.mockResolvedValue(inventory);

      const result = await service.updateSellerInventory(productId, sellerId, {
        stock: 25,
      });

      expect(inventoriesRepository.create).toHaveBeenCalledWith({
        product: { id: productId },
        stock: 0,
        reservedStock: 0,
      });

      expect(inventoriesRepository.save).toHaveBeenCalledTimes(2);
      expect(result.stock).toBe(25);
    });

    it('should reject an empty seller inventory update', async () => {
      await expect(
        service.updateSellerInventory('product-id', 'seller-id', {}),
      ).rejects.toThrow(BadRequestException);

      expect(productRepository.findOne).not.toHaveBeenCalled();
      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    it('should reject reserved stock greater than total stock', async () => {
      const inventory = {
        id: 'inventory-id',
        stock: 10,
        reservedStock: 5,
        product: { id: 'product-id' },
      } as Inventory;

      productRepository.findOne!.mockResolvedValue({
        id: 'product-id',
        seller: { id: 'seller-id' },
      } as Product);

      inventoriesRepository.findOne!.mockResolvedValue(inventory);

      await expect(
        service.updateSellerInventory('product-id', 'seller-id', {
          reservedStock: 20,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate product repository errors', async () => {
      const databaseError = new Error('Product lookup failed');

      productRepository.findOne!.mockRejectedValue(databaseError);

      await expect(
        service.updateSellerInventory('product-id', 'seller-id', {
          stock: 100,
        }),
      ).rejects.toThrow(databaseError);

      expect(inventoriesRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate inventory save errors', async () => {
      const databaseError = new Error('Inventory update failed');

      const inventory = {
        id: 'inventory-id',
        stock: 50,
        reservedStock: 10,
        product: { id: 'product-id' },
      } as Inventory;

      productRepository.findOne!.mockResolvedValue({
        id: 'product-id',
        seller: { id: 'seller-id' },
      } as Product);

      inventoriesRepository.findOne!.mockResolvedValue(inventory);
      inventoriesRepository.save!.mockRejectedValue(databaseError);

      await expect(
        service.updateSellerInventory('product-id', 'seller-id', {
          stock: 100,
        }),
      ).rejects.toThrow(databaseError);
    });

    /**
     * ------------------------------------------------------------------------
     * decreaseStock Tests
     * ------------------------------------------------------------------------
     */
    describe('decreaseStock', () => {
      /**
       * ----------------------------------------------------------------------
       * Should decrease stock successfully
       * ----------------------------------------------------------------------
       *
       * Scenario:
       *
       * Current stock: 100
       * Requested quantity: 20
       *
       * Expected:
       *
       * - Stock should decrease from 100 to 80.
       * - Updated inventory should be saved.
       * ----------------------------------------------------------------------
       */
      it('should decrease stock successfully', async () => {
        const inventory = {
          id: 'inventory-id',

          stock: 100,

          reservedStock: 10,

          product: {
            id: 'product-id',
          },

          createdAt: new Date(),

          updatedAt: new Date(),
        };

        /**
         * Mock inventory lookup.
         */
        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        /**
         * Mock saving the updated inventory.
         */
        inventoriesRepository.save.mockResolvedValue({
          ...inventory,
          stock: 80,
        });

        const result = await service.decreaseStock('product-id', 20);

        /**
         * Verify that stock was decreased correctly.
         */
        expect(inventory.stock).toBe(80);

        /**
         * Verify that the updated inventory was persisted.
         */
        expect(inventoriesRepository.save).toHaveBeenCalledWith(inventory);

        /**
         * Verify the returned inventory.
         */
        expect(result.stock).toBe(80);
      });

      /**
       * ----------------------------------------------------------------------
       * Should reject invalid quantity
       * ----------------------------------------------------------------------
       *
       * Business Rule:
       *
       * - Quantity must be greater than zero.
       *
       * Invalid examples:
       *
       * - 0
       * - negative numbers
       * ----------------------------------------------------------------------
       */
      it('should throw BadRequestException when quantity is not positive', async () => {
        const inventory = {
          id: 'inventory-id',

          stock: 100,

          reservedStock: 10,

          product: {
            id: 'product-id',
          },
        };

        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        await expect(service.decreaseStock('product-id', 0)).rejects.toThrow(
          BadRequestException,
        );

        /**
         * Inventory must not be saved
         * when the quantity is invalid.
         */
        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      });

      /**
       * ----------------------------------------------------------------------
       * Should reject when stock is insufficient
       * ----------------------------------------------------------------------
       *
       * Business Rule:
       *
       * Stock must never become negative.
       *
       * Example:
       *
       * Current stock: 5
       * Requested quantity: 10 ❌
       * ----------------------------------------------------------------------
       */
      it('should throw BadRequestException when stock is insufficient', async () => {
        const inventory = {
          id: 'inventory-id',

          stock: 5,

          reservedStock: 0,

          product: {
            id: 'product-id',
          },
        };

        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        await expect(service.decreaseStock('product-id', 10)).rejects.toThrow(
          BadRequestException,
        );

        /**
         * Inventory must not be saved
         * when there is not enough stock.
         */
        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      });

      it.each([
        0,
        -1,
        1.5,
        NaN,
        Infinity,
        -Infinity,
        Number.MAX_SAFE_INTEGER + 1,
      ])('should reject invalid quantity: %s', async (quantity) => {
        const inventory = {
          id: 'inventory-id',
          stock: 100,
          reservedStock: 10,
          product: { id: 'product-id' },
        };

        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        await expect(
          service.decreaseStock('product-id', quantity),
        ).rejects.toThrow(BadRequestException);

        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      });

      it('should propagate repository save errors', async () => {
        const databaseError = new Error('Stock decrease failed');

        const inventory = {
          id: 'inventory-id',
          stock: 100,
          reservedStock: 10,
          product: { id: 'product-id' },
        } as Inventory;

        jest.spyOn(service, 'findByProductId').mockResolvedValue(inventory);

        inventoriesRepository.save!.mockRejectedValue(databaseError);

        await expect(service.decreaseStock('product-id', 20)).rejects.toThrow(
          databaseError,
        );

        expect(inventory.stock).toBe(80);
        expect(inventoriesRepository.save).toHaveBeenCalledWith(inventory);
      });
    });

    /**
     * ------------------------------------------------------------------------
     * increaseStock Tests
     * ------------------------------------------------------------------------
     */
    describe('increaseStock', () => {
      /**
       * ----------------------------------------------------------------------
       * Should increase stock successfully
       * ----------------------------------------------------------------------
       *
       * Scenario:
       *
       * Current stock: 50
       * Requested quantity: 20
       *
       * Expected:
       *
       * - Stock should increase from 50 to 70.
       * - Updated inventory should be saved.
       * ----------------------------------------------------------------------
       */
      it('should increase stock successfully', async () => {
        const inventory = {
          id: 'inventory-id',

          stock: 50,

          reservedStock: 5,

          product: {
            id: 'product-id',
          },

          createdAt: new Date(),

          updatedAt: new Date(),
        };

        /**
         * Mock inventory lookup.
         */
        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        /**
         * Mock saving the updated inventory.
         */
        inventoriesRepository.save.mockResolvedValue({
          ...inventory,
          stock: 70,
        });

        const result = await service.increaseStock('product-id', 20);

        /**
         * Verify that stock was increased correctly.
         */
        expect(inventory.stock).toBe(70);

        /**
         * Verify that the updated inventory was persisted.
         */
        expect(inventoriesRepository.save).toHaveBeenCalledWith(inventory);

        /**
         * Verify the returned inventory.
         */
        expect(result.stock).toBe(70);
      });

      /**
       * ----------------------------------------------------------------------
       * Should reject invalid quantity
       * ----------------------------------------------------------------------
       *
       * Business Rule:
       *
       * Quantity must be greater than zero.
       *
       * Invalid example:
       *
       * - 0
       * ----------------------------------------------------------------------
       */
      it('should throw BadRequestException when quantity is not positive', async () => {
        const inventory = {
          id: 'inventory-id',

          stock: 50,

          reservedStock: 5,

          product: {
            id: 'product-id',
          },
        };

        /**
         * Mock inventory lookup.
         */
        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        await expect(service.increaseStock('product-id', 0)).rejects.toThrow(
          BadRequestException,
        );

        /**
         * Inventory must not be saved
         * when the quantity is invalid.
         */
        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      });

      it.each([
        0,
        -1,
        1.5,
        NaN,
        Infinity,
        -Infinity,
        Number.MAX_SAFE_INTEGER + 1,
      ])('should reject invalid quantity: %s', async (quantity) => {
        const inventory = {
          id: 'inventory-id',
          stock: 50,
          reservedStock: 5,
          product: { id: 'product-id' },
        };

        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        await expect(
          service.increaseStock('product-id', quantity),
        ).rejects.toThrow(BadRequestException);

        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      });

      /**
       * ----------------------------------------------------------------------
       * Should reject negative quantity
       * ----------------------------------------------------------------------
       *
       * Negative quantities are invalid because
       * increaseStock must only increase inventory.
       * ----------------------------------------------------------------------
       */
      it('should throw BadRequestException when quantity is negative', async () => {
        const inventory = {
          id: 'inventory-id',

          stock: 50,

          reservedStock: 5,

          product: {
            id: 'product-id',
          },
        };

        /**
         * Mock inventory lookup.
         */
        jest
          .spyOn(service, 'findByProductId')
          .mockResolvedValue(inventory as Inventory);

        await expect(service.increaseStock('product-id', -10)).rejects.toThrow(
          BadRequestException,
        );

        /**
         * Inventory must not be saved
         * when the quantity is negative.
         */
        expect(inventoriesRepository.save).not.toHaveBeenCalled();
      });

      it('should propagate repository save errors', async () => {
        const databaseError = new Error('Stock increase failed');

        const inventory = {
          id: 'inventory-id',
          stock: 50,
          reservedStock: 5,
          product: { id: 'product-id' },
        } as Inventory;

        jest.spyOn(service, 'findByProductId').mockResolvedValue(inventory);

        inventoriesRepository.save!.mockRejectedValue(databaseError);

        await expect(service.increaseStock('product-id', 20)).rejects.toThrow(
          databaseError,
        );

        expect(inventory.stock).toBe(70);
        expect(inventoriesRepository.save).toHaveBeenCalledWith(inventory);
      });
    });
  });
});
