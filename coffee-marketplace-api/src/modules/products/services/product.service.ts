import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import { Repository } from 'typeorm';

import { Product } from '../entities/product.entity';
import { UsersService } from '../../../modules/users/services/user.service';
import { JwtPayload } from '../../../modules/auth/interfaces/jwt-payload.interface';
import { CreateProductDto, UpdateProductDto } from '../dto';
import { SYSTEM_ROLES } from '../../../common/constants/system-roles.constant';
import { ProductStatus } from '../enums';
import { InventoryService } from '../../inventoryes/services/inventory.service';

/**
 * ------------------------------------------------------------------------
 * Product Service
 * ------------------------------------------------------------------------
 *
 * Handles all product business logic.
 *
 * Responsibilities
 * ------------------------------------------------------------------------
 *
 * - Create product
 * - Update product
 * - Delete product
 * - Retrieve products
 *
 * Business Rules
 * ------------------------------------------------------------------------
 *
 * - Product slug must be unique.
 * - Seller can manage only their own products.
 * - Products cannot have empty prices.
 * ------------------------------------------------------------------------
 */
@Injectable()
export class ProductService {
  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    private readonly usersService: UsersService,
    private readonly inventoryService: InventoryService,
  ) {}

  /**
   * ------------------------------------------------------------------------
   * Find Product Or Fail
   * ------------------------------------------------------------------------
   *
   * Loads a product by its identifier.
   *
   * Throws:
   * NotFoundException
   *
   * if product does not exist.
   * ------------------------------------------------------------------------
   */
  private async findProductOrFail(id: string): Promise<Product> {
    const product = await this.productsRepository.findOne({
      where: {
        id,
      },

      relations: {
        seller: true,
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    return product;
  }

  /**
   * ------------------------------------------------------------------------
   * Ensure Slug Is Unique
   * ------------------------------------------------------------------------
   *
   * Business Rule:
   *
   * Product slug must be unique.
   *
   * Throws:
   *
   * ConflictException
   * ------------------------------------------------------------------------
   */
  private async ensureSlugUnique(slug: string): Promise<void> {
    const exists = await this.productsRepository.exists({
      where: {
        slug,
      },
    });

    if (exists) {
      throw new ConflictException('Product slug already exists.');
    }
  }

  /**
   * ------------------------------------------------------------------------
   * Ensure Seller Owns Product
   * ------------------------------------------------------------------------
   *
   * Business Rule:
   *
   * Sellers may only manage
   * their own products.
   *
   * Throws:
   *
   * ForbiddenException
   * ------------------------------------------------------------------------
   */
  private ensureSellerOwnsProduct(product: Product, sellerId: string): void {
    if (product.seller.id !== sellerId) {
      throw new ForbiddenException('You cannot manage this product.');
    }
  }

  /**
   * ------------------------------------------------------------------------
   * Create Product
   * ------------------------------------------------------------------------
   *
   * Creates a new product owned by
   * the authenticated seller.
   *
   * Business Rules
   * ------------------------------------------------------------------------
   *
   * - Only sellers can create products.
   * - Product slug must be unique.
   * - Product owner is always current seller.
   * ------------------------------------------------------------------------
   */
  async create(
    currentUser: JwtPayload,
    dto: CreateProductDto,
  ): Promise<Product> {
    /**
     * Only sellers may create products.
     */
    if (currentUser.role !== SYSTEM_ROLES.SELLER) {
      throw new ForbiddenException('Only sellers can create products.');
    }

    /**
     * Slug must be unique.
     */
    await this.ensureSlugUnique(dto.slug);

    /**
     * Load seller.
     */
    const seller = await this.usersService.findById(currentUser.sub);

    /**
     * Create entity.
     */
    const product = this.productsRepository.create({
      ...dto,

      seller,

      status: dto.status ?? ProductStatus.DRAFT,
    });

    /**
     * Save product.
     */
    const created = await this.productsRepository.save(product);

    /**
     * Every product must have one inventory record.
     *
     * Create the initial inventory with zero stock
     * immediately after product creation.
     */
    await this.inventoryService.createForProduct(created.id);

    return created;
  }

  /**
   * ------------------------------------------------------------------------
   * Update Product
   * ------------------------------------------------------------------------
   *
   * Updates an existing product.
   *
   * Business Rules
   * ------------------------------------------------------------------------
   *
   * - Only sellers can update products.
   * - Seller can update only their own products.
   * - Slug must remain unique.
   * ------------------------------------------------------------------------
   */
  async update(
    id: string,
    currentUser: JwtPayload,
    dto: UpdateProductDto,
  ): Promise<Product> {
    /**
     * Only sellers may update products.
     */
    if (currentUser.role !== SYSTEM_ROLES.SELLER) {
      throw new ForbiddenException('Only sellers can update products.');
    }

    /**
     * Load product.
     */
    const product = await this.findProductOrFail(id);

    /**
     * Verify ownership.
     */
    this.ensureSellerOwnsProduct(product, currentUser.sub);

    /**
     * Validate slug if changed.
     */
    if (dto.slug && dto.slug !== product.slug) {
      await this.ensureSlugUnique(dto.slug);
    }

    /**
     * Apply changes.
     */
    if (dto.title !== undefined) {
      product.title = dto.title;
    }

    if (dto.slug !== undefined) {
      product.slug = dto.slug;
    }

    if (dto.description !== undefined) {
      product.description = dto.description;
    }

    if (dto.price !== undefined) {
      product.price = dto.price;
    }

    if (dto.originalPrice !== undefined) {
      product.originalPrice = dto.originalPrice;
    }

    if (dto.productType !== undefined) {
      product.productType = dto.productType;
    }

    if (dto.weight !== undefined) {
      product.weight = dto.weight;
    }

    if (dto.originCountry !== undefined) {
      product.originCountry = dto.originCountry;
    }

    if (dto.hasWarranty !== undefined) {
      product.hasWarranty = dto.hasWarranty;
    }

    if (dto.warrantyDescription !== undefined) {
      product.warrantyDescription = dto.warrantyDescription;
    }

    if (dto.status !== undefined) {
      product.status = dto.status;
    }

    /**
     * Save changes.
     */
    return this.productsRepository.save(product);
  }

  /**
   * ------------------------------------------------------------------------
   * Soft Delete Product
   * ------------------------------------------------------------------------
   *
   * Soft deletes an existing product.
   *
   * Business Rules
   * ------------------------------------------------------------------------
   *
   * - Only sellers can delete products.
   * - Seller can delete only their own products.
   * - Product is soft deleted.
   * ------------------------------------------------------------------------
   */
  async softDelete(id: string, currentUser: JwtPayload): Promise<void> {
    /**
     * Only sellers may delete products.
     */
    if (currentUser.role !== SYSTEM_ROLES.SELLER) {
      throw new ForbiddenException('Only sellers can delete products.');
    }

    /**
     * Load product.
     */
    const product = await this.findProductOrFail(id);

    /**
     * Verify ownership.
     */
    this.ensureSellerOwnsProduct(product, currentUser.sub);

    /**
     * Soft delete product.
     */
    await this.productsRepository.softRemove(product);
  }

  /**
   * ------------------------------------------------------------------------
   * Find All Products
   * ------------------------------------------------------------------------
   *
   * Returns all active products.
   *
   * Used by:
   *
   * GET /products
   *
   * Notes
   * ------------------------------------------------------------------------
   *
   * Soft deleted products are automatically excluded.
   * ------------------------------------------------------------------------
   */
  async findAll(): Promise<Product[]> {
    return this.productsRepository.find({
      where: {
        status: ProductStatus.ACTIVE,
      },

      order: {
        createdAt: 'DESC',
      },
    });
  }

  /**
   * ------------------------------------------------------------------------
   * Normalize Support Chat Search Query
   * ------------------------------------------------------------------------
   *
   * Normalizes customer messages before product search.
   *
   * Responsibilities
   * ------------------------------------------------------------------------
   * - Normalize Persian and Arabic character variations.
   * - Remove diacritics and punctuation.
   * - Normalize whitespace and Persian half-spaces.
   * - Remove common question and conversational words.
   *
   * @param query Customer's original message.
   * @returns Normalized product search keywords.
   * ------------------------------------------------------------------------
   */
  private normalizeSupportChatSearchQuery(query: string): string {
    const normalizedQuery = query
      .trim()
      .toLowerCase()
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[\u200c\u200f]/g, ' ')
      .replace(/[؟?!،,؛;.:()[\]{}"«»]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const stopWords = new Set([
      'سلام',
      'درود',
      'ببخشید',
      'لطفا',
      'لطفاً',
      'خواهشا',
      'خواهشاً',
      'آیا',
      'ایا',
      'من',
      'ما',
      'شما',
      'چه',
      'چی',
      'کدام',
      'کدوم',
      'در',
      'از',
      'به',
      'برای',
      'را',
      'رو',
      'این',
      'آن',
      'اون',
      'یک',
      'یه',
      'فروشگاه',
      'محصول',
      'محصولات',
      'کالا',
      'کالاها',
      'دارید',
      'دارین',
      'داری',
      'دارند',
      'دارن',
      'نشان',
      'نشون',
      'دهید',
      'بدهید',
      'بدید',
    ]);

    return normalizedQuery
      .split(/\s+/)
      .filter((word) => word.length > 0 && !stopWords.has(word))
      .join(' ')
      .trim();
  }

  /**
   * ------------------------------------------------------------------------
   * Search Products For Support Chat
   * ------------------------------------------------------------------------
   *
   * Searches active products using keyword matching and trigram similarity.
   *
   * Responsibilities
   * ------------------------------------------------------------------------
   * - Normalize customer search queries.
   * - Match individual keywords across searchable product fields.
   * - Detect approximate product title matches using pg_trgm.
   * - Load inventory information.
   * - Include out-of-stock products.
   * - Prioritize relevant products.
   *
   * @param query Customer's original message.
   * @returns Up to five matching products with inventory information.
   * ------------------------------------------------------------------------
   */
  async searchForSupportChat(query: string): Promise<Product[]> {
    const normalizedQuery = this.normalizeSupportChatSearchQuery(query);

    if (!normalizedQuery) {
      return [];
    }

    const keywords = normalizedQuery.split(/\s+/);

    const queryBuilder = this.productsRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.inventory', 'inventory')
      .select([
        'product.id',
        'product.title',
        'product.description',
        'product.price',
        'product.originalPrice',
        'product.productType',
        'product.weight',
        'product.caffeineLevel',
        'product.flavorNotes',
        'product.originCountry',
        'product.ingredients',
        'product.benefits',
        'product.howToUse',
        'product.recommended',
        'product.createdAt',
        'inventory.id',
        'inventory.stock',
        'inventory.reservedStock',
      ])
      .where('product.status = :status', {
        status: ProductStatus.ACTIVE,
      });

    /**
     * Match the complete query against the product title.
     */
    queryBuilder.andWhere(
      `(
      product.title ILIKE :searchTerm
      OR similarity(product.title, :normalizedQuery) >= :similarityThreshold
      OR ${keywords
        .map((_, index) => {
          const parameterName = `keyword${index}`;

          return `(
            product.title ILIKE :${parameterName}
            OR product.description ILIKE :${parameterName}
            OR product.originCountry ILIKE :${parameterName}
            OR product.flavorNotes ILIKE :${parameterName}
            OR product.ingredients ILIKE :${parameterName}
            OR product.benefits ILIKE :${parameterName}
            OR product.howToUse ILIKE :${parameterName}
          )`;
        })
        .join(' OR ')}
    )`,
      {
        searchTerm: `%${normalizedQuery}%`,
        normalizedQuery,
        similarityThreshold: 0.3,
        ...Object.fromEntries(
          keywords.map((keyword, index) => [`keyword${index}`, `%${keyword}%`]),
        ),
      },
    );

    /**
     * Rank results by title similarity and recommendation status.
     */
    queryBuilder
      .addSelect(
        'similarity(product.title, :normalizedQuery)',
        'title_similarity',
      )
      .orderBy('title_similarity', 'DESC')
      .addOrderBy('product.recommended', 'DESC')
      .addOrderBy('product.createdAt', 'DESC')
      .take(5);

    return queryBuilder.getMany();
  }

  async findAllForSupportChat(): Promise<Product[]> {
    const products = await this.productsRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.inventory', 'inventory')
      .select([
        'product.id',
        'product.title',
        'product.description',
        'product.price',
        'product.originalPrice',
        'product.productType',
        'product.weight',
        'product.caffeineLevel',
        'product.flavorNotes',
        'product.originCountry',
        'product.ingredients',
        'product.benefits',
        'product.howToUse',
        'product.recommended',
        'product.createdAt',
        'inventory.id',
        'inventory.stock',
        'inventory.reservedStock',
      ])
      .where('product.status = :status', {
        status: ProductStatus.ACTIVE,
      })
      .orderBy('product.recommended', 'DESC')
      .addOrderBy('product.createdAt', 'DESC')
      .getMany();

    console.log('Support chat products count:', products.length);
    console.log(
      'Support chat products:',
      products.map((product) => ({
        id: product.id,
        title: product.title,
        inventory: product.inventory,
      })),
    );

    return products;
  }
  /**
   * ------------------------------------------------------------------------
   * Find Products By IDs For Support Chat
   * ------------------------------------------------------------------------
   *
   * Retrieves active products by their identifiers for conversational
   * product context resolution.
   *
   * Responsibilities:
   *
   * - Retrieve products using their UUIDs.
   * - Include inventory information.
   * - Exclude inactive and soft-deleted products.
   * - Preserve the requested product order.
   *
   * @param productIds Product identifiers referenced in the conversation.
   * @returns Active products with their inventory information.
   * ------------------------------------------------------------------------
   */
  async findProductsByIdsForSupportChat(
    productIds: string[],
  ): Promise<Product[]> {
    if (productIds.length === 0) {
      return [];
    }

    const uniqueProductIds = [...new Set(productIds)];

    const products = await this.productsRepository
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.inventory', 'inventory')
      .select([
        'product.id',
        'product.title',
        'product.description',
        'product.price',
        'product.originalPrice',
        'product.productType',
        'product.weight',
        'product.caffeineLevel',
        'product.flavorNotes',
        'product.originCountry',
        'product.ingredients',
        'product.benefits',
        'product.howToUse',
        'product.recommended',
        'product.createdAt',
        'inventory.id',
        'inventory.stock',
        'inventory.reservedStock',
      ])
      .where('product.id IN (:...productIds)', {
        productIds: uniqueProductIds,
      })
      .andWhere('product.status = :status', {
        status: ProductStatus.ACTIVE,
      })
      .getMany();

    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );

    return uniqueProductIds
      .map((productId) => productsById.get(productId))
      .filter((product): product is Product => product !== undefined);
  }

  /**
   * ------------------------------------------------------------------------
   * Find Seller Products
   * ------------------------------------------------------------------------
   *
   * Returns products owned by a specific seller.
   *
   * Used by:
   *
   * GET /seller/products
   *
   * Business Rules:
   *
   * - Seller can only see products that belong to them.
   * - Soft deleted products are excluded.
   * ------------------------------------------------------------------------
   */
  async findSellerProducts(sellerId: string): Promise<Product[]> {
    return this.productsRepository.find({
      where: {
        seller: {
          id: sellerId,
        },
      },

      order: {
        createdAt: 'DESC',
      },
    });
  }

  /**
   * ------------------------------------------------------------------------
   * Find Product
   * ------------------------------------------------------------------------
   *
   * Returns one product by identifier.
   *
   * Used by:
   *
   * GET /products/:id
   * ------------------------------------------------------------------------
   */
  async findOne(id: string): Promise<Product> {
    return this.findProductOrFail(id);
  }

  /**
   * Updates the selling price of a product after
   * a product discount has been applied.
   *
   * The discounted price must be a valid non-negative number.
   * A zero price is allowed for fully discounted products.
   */
  async applyDiscountedPrice(
    productId: string,
    discountedPrice: string,
  ): Promise<void> {
    const normalizedPrice = discountedPrice.trim();
    const numericPrice = Number(normalizedPrice);

    // Reject empty, negative, and non-finite discounted prices.
    if (
      normalizedPrice.length === 0 ||
      !Number.isFinite(numericPrice) ||
      numericPrice < 0
    ) {
      throw new BadRequestException('Invalid discounted price.');
    }

    const product = await this.findProductOrFail(productId);

    product.price = numericPrice;

    await this.productsRepository.save(product);
  }

  /**
   * ------------------------------------------------------------------------
   * Find All Products For Admin
   * ------------------------------------------------------------------------
   *
   * Returns all products for administration.
   *
   * Business Rule:
   *
   * Admin can see all products regardless of status.
   *
   * Includes:
   *
   * - Active products
   * - Pending products
   * - Inactive products
   * ------------------------------------------------------------------------
   */
  async findAllAdmin(): Promise<Product[]> {
    return this.productsRepository.find({
      order: {
        createdAt: 'DESC',
      },
    });
  }

  /**
   * ------------------------------------------------------------------------
   * Admin Update Product
   * ------------------------------------------------------------------------
   *
   * Updates any product regardless of ownership.
   *
   * Business Rule:
   *
   * Admin can manage all products.
   * ------------------------------------------------------------------------
   */
  async adminUpdate(
    id: string,

    dto: UpdateProductDto,
  ): Promise<Product> {
    const product = await this.productsRepository.findOne({
      where: {
        id,
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    /**
     * Update editable fields.
     */
    if (dto.title !== undefined) {
      product.title = dto.title;
    }

    if (dto.description !== undefined) {
      product.description = dto.description;
    }

    if (dto.price !== undefined) {
      product.price = dto.price;
    }

    return this.productsRepository.save(product);
  }

  /**
   * ------------------------------------------------------------------------
   * Admin Delete Product
   * ------------------------------------------------------------------------
   *
   * Soft deletes any product.
   *
   * Business Rule:
   *
   * Admin is allowed to remove
   * any product from platform.
   * ------------------------------------------------------------------------
   */
  async adminDelete(id: string): Promise<Product> {
    const product = await this.productsRepository.findOne({
      where: {
        id,
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    return this.productsRepository.softRemove(product);
  }

  /**
   * ------------------------------------------------------------------------
   * Increase Product Sold Count
   * ------------------------------------------------------------------------
   *
   * Increases the total number of successfully sold
   * items for a product.
   *
   * This operation is triggered only after
   * a successful payment.
   *
   * Business Rules:
   *
   * - The product must exist.
   * - The quantity must be greater than zero.
   * - Sold count can only increase after
   *   successful payment verification.
   * ------------------------------------------------------------------------
   */
  async increaseSoldCount(
    productId: string,
    quantity: number,
  ): Promise<Product> {
    /**
     * Quantity must be a positive safe integer.
     *
     * Fractional, infinite, NaN, zero, and negative values
     * are not valid product quantities.
     */
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new BadRequestException(
        'Quantity must be a positive safe integer.',
      );
    }

    /**
     * Load the product.
     */
    const product = await this.findProductOrFail(productId);

    /**
     * Increase the total number of successfully
     * sold product items.
     */
    product.soldCount += quantity;

    /**
     * Persist the updated sold count.
     */
    return this.productsRepository.save(product);
  }
}
