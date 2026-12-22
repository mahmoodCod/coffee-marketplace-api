import { ProductService } from '../../products/services/product.service';
import { SearchProductsTool } from './search-products.tool';

describe('SearchProductsTool', () => {
  let tool: SearchProductsTool;

  const mockProductService = {
    searchForSupportChat: jest.fn(),
  };

  // Create a representative product without coupling tests to entity constructors.
  const createProduct = (overrides: Record<string, unknown> = {}) => ({
    id: '750e8400-e29b-41d4-a716-446655440000',
    title: 'قهوه عربیکا',
    description: 'قهوه عربیکا با عطر و طعم ملایم',
    price: '350000',
    originalPrice: '400000',
    productType: 'coffee',
    weight: '250g',
    caffeineLevel: 'medium',
    flavorNotes: ['chocolate', 'caramel'],
    originCountry: 'Brazil',
    ingredients: ['Arabica coffee'],
    benefits: ['Rich aroma'],
    howToUse: 'Use in an espresso machine.',
    recommended: true,
    inventory: {
      stock: 10,
      reservedStock: 2,
    },
    ...overrides,
  });

  beforeEach(() => {
    // Reset all mocks to keep test cases independent.
    jest.clearAllMocks();

    tool = new SearchProductsTool(
      mockProductService as unknown as ProductService,
    );

    mockProductService.searchForSupportChat.mockResolvedValue([
      createProduct(),
    ]);
  });

  describe('tool definition', () => {
    it('should expose the expected tool name', () => {
      expect(tool.name).toBe('search_products');
    });

    it('should provide a non-empty description', () => {
      expect(tool.description).toBeTruthy();
      expect(typeof tool.description).toBe('string');
    });

    it('should define a required string query parameter', () => {
      expect(tool.parameters).toEqual({
        type: 'object',
        properties: {
          query: {
            type: 'string',
            minLength: 1,
            maxLength: 200,
            description: 'The product search query.',
          },
        },
        required: ['query'],
        additionalProperties: false,
      });
    });
  });

  describe('execute', () => {
    it('should search products using the provided query', async () => {
      // Execute a product search with a representative customer query.
      await tool.execute({ query: 'قهوه عربیکا' });

      expect(mockProductService.searchForSupportChat).toHaveBeenCalledTimes(1);

      expect(mockProductService.searchForSupportChat).toHaveBeenCalledWith(
        'قهوه عربیکا',
      );
    });

    it('should return a successful response containing matching products', async () => {
      const result = await tool.execute({
        query: 'arabica',
      });

      expect(result).toMatchObject({
        success: true,
        count: 1,
        products: [
          {
            title: 'قهوه عربیکا',
            description: 'قهوه عربیکا با عطر و طعم ملایم',
            price: 350000,
            originalPrice: 400000,
            availableStock: 8,
            availability: 'available',
          },
        ],
      });
    });

    it('should return internal product IDs separately from product information', async () => {
      // Internal IDs are retained for backend reference management.
      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        productIds: string[];
        products: Record<string, unknown>[];
      };

      expect(result.productIds).toEqual([
        '750e8400-e29b-41d4-a716-446655440000',
      ]);

      // Customer-facing product objects must not expose database IDs.
      expect(result.products[0]).not.toHaveProperty('id');
    });

    it('should return the correct number of matching products', async () => {
      // Simulate multiple matching products.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct(),
        createProduct({
          id: '850e8400-e29b-41d4-a716-446655440001',
          title: 'قهوه روبوستا',
        }),
      ]);

      const result = (await tool.execute({
        query: 'coffee',
      })) as {
        count: number;
        products: unknown[];
        productIds: string[];
      };

      expect(result.count).toBe(2);
      expect(result.products).toHaveLength(2);
      expect(result.productIds).toHaveLength(2);
    });

    it('should return an empty successful response when no products match', async () => {
      // Simulate a search that finds no matching products.
      mockProductService.searchForSupportChat.mockResolvedValue([]);

      const result = await tool.execute({
        query: 'non-existing-product',
      });

      expect(result).toEqual({
        success: true,
        productIds: [],
        count: 0,
        products: [],
      });
    });

    it('should convert string prices into numbers', async () => {
      // Database numeric columns may be returned as strings.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          price: '250000',
          originalPrice: '300000',
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          price: number;
          originalPrice: number | null;
        }>;
      };

      expect(result.products[0].price).toBe(250000);
      expect(result.products[0].originalPrice).toBe(300000);
      expect(typeof result.products[0].price).toBe('number');
      expect(typeof result.products[0].originalPrice).toBe('number');
    });

    it('should return null when the original price is not provided', async () => {
      // Products without a previous price should not expose an undefined value.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          originalPrice: null,
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          originalPrice: number | null;
        }>;
      };

      expect(result.products[0].originalPrice).toBeNull();
    });

    it('should preserve zero as a valid original price value', async () => {
      // Zero must not be confused with a missing original price.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          originalPrice: 0,
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          originalPrice: number | null;
        }>;
      };

      expect(result.products[0].originalPrice).toBe(0);
    });

    it('should calculate available stock after subtracting reserved stock', async () => {
      // Only unreserved inventory can be sold.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          inventory: {
            stock: 20,
            reservedStock: 7,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          availableStock: number | null;
          availability: string;
        }>;
      };

      expect(result.products[0].availableStock).toBe(13);
      expect(result.products[0].availability).toBe('available');
    });

    it('should report unavailable when all stock is reserved', async () => {
      // Fully reserved inventory cannot be sold.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          inventory: {
            stock: 10,
            reservedStock: 10,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          availableStock: number | null;
          availability: string;
        }>;
      };

      expect(result.products[0].availableStock).toBe(0);
      expect(result.products[0].availability).toBe('unavailable');
    });

    it('should report unavailable when stock is zero', async () => {
      // Products without physical stock must not be presented as available.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          inventory: {
            stock: 0,
            reservedStock: 0,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          availableStock: number | null;
          availability: string;
        }>;
      };

      expect(result.products[0].availableStock).toBe(0);
      expect(result.products[0].availability).toBe('unavailable');
    });

    it('should never return negative available stock', async () => {
      // Defensive handling prevents inconsistent inventory data from
      // producing a negative sellable quantity.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          inventory: {
            stock: 5,
            reservedStock: 8,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          availableStock: number | null;
          availability: string;
        }>;
      };

      expect(result.products[0].availableStock).toBe(0);
      expect(result.products[0].availability).toBe('unavailable');
    });

    it('should report unknown availability when inventory is missing', async () => {
      // Missing inventory data must not be interpreted as zero stock.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createProduct({
          inventory: null,
        }),
      ]);

      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<{
          availableStock: number | null;
          availability: string;
        }>;
      };

      expect(result.products[0].availableStock).toBeNull();
      expect(result.products[0].availability).toBe('unknown');
    });

    it('should preserve all supported product information', async () => {
      // Verify that the tool maps the complete customer-safe product details.
      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<Record<string, unknown>>;
      };

      expect(result.products[0]).toEqual({
        title: 'قهوه عربیکا',
        description: 'قهوه عربیکا با عطر و طعم ملایم',
        price: 350000,
        originalPrice: 400000,
        type: 'coffee',
        weight: '250g',
        caffeineLevel: 'medium',
        flavorNotes: ['chocolate', 'caramel'],
        originCountry: 'Brazil',
        ingredients: ['Arabica coffee'],
        benefits: ['Rich aroma'],
        howToUse: 'Use in an espresso machine.',
        recommended: true,
        availableStock: 8,
        availability: 'available',
      });
    });

    it('should not expose inventory internals in product information', async () => {
      // Stock and reservation details should be represented only through
      // the calculated customer-safe availability fields.
      const result = (await tool.execute({
        query: 'arabica',
      })) as {
        products: Array<Record<string, unknown>>;
      };

      expect(result.products[0]).not.toHaveProperty('inventory');
      expect(result.products[0]).not.toHaveProperty('stock');
      expect(result.products[0]).not.toHaveProperty('reservedStock');
    });

    it('should preserve the order of products returned by ProductService', async () => {
      // The tool should not unexpectedly reorder search results.
      const firstProduct = createProduct({
        id: 'product-1',
        title: 'First product',
      });

      const secondProduct = createProduct({
        id: 'product-2',
        title: 'Second product',
      });

      mockProductService.searchForSupportChat.mockResolvedValue([
        firstProduct,
        secondProduct,
      ]);

      const result = (await tool.execute({
        query: 'coffee',
      })) as {
        products: Array<{
          title: string;
        }>;
      };

      expect(result.products.map((product) => product.title)).toEqual([
        'First product',
        'Second product',
      ]);
    });

    it('should propagate ProductService errors', async () => {
      // The executor layer is responsible for handling tool execution errors.
      mockProductService.searchForSupportChat.mockRejectedValue(
        new Error('Database connection failed'),
      );

      await expect(
        tool.execute({
          query: 'arabica',
        }),
      ).rejects.toThrow('Database connection failed');
    });
  });
});
