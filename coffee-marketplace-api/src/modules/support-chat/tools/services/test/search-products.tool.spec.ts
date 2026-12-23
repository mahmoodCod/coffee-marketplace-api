import { ProductService } from '../../../../products/services/product.service';
import { SearchProductsTool } from '../../search-products.tool';

describe('SearchProductsTool', () => {
  let tool: SearchProductsTool;

  // Mock ProductService to isolate tool behavior from database operations.
  const mockProductService = {
    searchForSupportChat: jest.fn(),
  };

  // Create a reusable product fixture with realistic marketplace data.
  const createMockProduct = (overrides: Record<string, unknown> = {}) => ({
    id: 'product-uuid-1',
    title: 'Arabica Coffee',
    description: 'Premium Arabica coffee beans.',
    price: '350000',
    originalPrice: '400000',
    productType: 'coffee',
    weight: 250,
    caffeineLevel: 'medium',
    flavorNotes: ['chocolate', 'caramel'],
    originCountry: 'Brazil',
    ingredients: ['100% Arabica coffee'],
    benefits: ['Rich aroma'],
    howToUse: 'Brew with hot water.',
    recommended: true,
    inventory: {
      stock: 10,
      reservedStock: 2,
    },
    ...overrides,
  });

  beforeEach(() => {
    // Reset mocks to ensure tests do not share previous results.
    jest.clearAllMocks();

    tool = new SearchProductsTool(
      mockProductService as unknown as ProductService,
    );
  });

  describe('tool definition', () => {
    it('should expose the expected tool name and description', () => {
      // Verify the metadata used when registering the tool.
      expect(tool.name).toBe('search_products');
      expect(tool.description).toContain('Search active marketplace products');
    });

    it('should define a valid query parameter schema', () => {
      // Verify the input contract provided to AI providers.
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
      // Arrange a successful product search response.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct(),
      ]);

      await tool.execute({ query: 'Arabica coffee' });

      // Ensure the original query is passed to ProductService.
      expect(mockProductService.searchForSupportChat).toHaveBeenCalledWith(
        'Arabica coffee',
      );
    });

    it('should return product information and internal product IDs', async () => {
      // Arrange a product with inventory information.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct(),
      ]);

      const result = await tool.execute({
        query: 'Arabica coffee',
      });

      // Verify internal identifiers and customer-safe product data separately.
      expect(result).toEqual({
        success: true,
        productIds: ['product-uuid-1'],
        count: 1,
        products: [
          {
            title: 'Arabica Coffee',
            description: 'Premium Arabica coffee beans.',
            price: 350000,
            originalPrice: 400000,
            type: 'coffee',
            weight: 250,
            caffeineLevel: 'medium',
            flavorNotes: ['chocolate', 'caramel'],
            originCountry: 'Brazil',
            ingredients: ['100% Arabica coffee'],
            benefits: ['Rich aroma'],
            howToUse: 'Brew with hot water.',
            recommended: true,
            availableStock: 8,
            availability: 'available',
          },
        ],
      });
    });

    it('should calculate available stock after subtracting reserved stock', async () => {
      // Simulate inventory where some stock is reserved for other orders.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct({
          inventory: {
            stock: 20,
            reservedStock: 7,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'Arabica',
      })) as {
        products: Array<{
          availableStock: number;
          availability: string;
        }>;
      };

      // Only unreserved stock should be reported as available.
      expect(result.products[0].availableStock).toBe(13);
      expect(result.products[0].availability).toBe('available');
    });

    it('should mark products as unavailable when no stock is available', async () => {
      // Simulate inventory where all stock has been reserved.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct({
          inventory: {
            stock: 10,
            reservedStock: 10,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'Arabica',
      })) as {
        products: Array<{
          availableStock: number;
          availability: string;
        }>;
      };

      // A zero available-stock value must be reported as unavailable.
      expect(result.products[0].availableStock).toBe(0);
      expect(result.products[0].availability).toBe('unavailable');
    });

    it('should never return negative available stock', async () => {
      // Simulate inconsistent inventory values where reserved stock exceeds stock.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct({
          inventory: {
            stock: 5,
            reservedStock: 8,
          },
        }),
      ]);

      const result = (await tool.execute({
        query: 'Arabica',
      })) as {
        products: Array<{
          availableStock: number;
          availability: string;
        }>;
      };

      // Clamp the calculated stock to zero instead of returning a negative value.
      expect(result.products[0].availableStock).toBe(0);
      expect(result.products[0].availability).toBe('unavailable');
    });

    it('should report unknown availability when inventory is missing', async () => {
      // Simulate a product without an associated inventory record.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct({
          inventory: null,
        }),
      ]);

      const result = (await tool.execute({
        query: 'Arabica',
      })) as {
        products: Array<{
          availableStock: number | null;
          availability: string;
        }>;
      };

      // Missing inventory must not be interpreted as zero stock.
      expect(result.products[0].availableStock).toBeNull();
      expect(result.products[0].availability).toBe('unknown');
    });

    it('should return an empty product list when no products are found', async () => {
      // Simulate a search that does not match any products.
      mockProductService.searchForSupportChat.mockResolvedValue([]);

      const result = await tool.execute({
        query: 'nonexistent product',
      });

      // Verify the tool returns a successful empty result.
      expect(result).toEqual({
        success: true,
        productIds: [],
        count: 0,
        products: [],
      });
    });

    it('should convert a missing original price to null', async () => {
      // Simulate a product without an original price.
      mockProductService.searchForSupportChat.mockResolvedValue([
        createMockProduct({
          originalPrice: null,
        }),
      ]);

      const result = (await tool.execute({
        query: 'Arabica',
      })) as {
        products: Array<{
          originalPrice: number | null;
        }>;
      };

      // Missing original price should be represented consistently.
      expect(result.products[0].originalPrice).toBeNull();
    });

    it('should propagate ProductService errors', async () => {
      // Simulate a database or product-search failure.
      mockProductService.searchForSupportChat.mockRejectedValue(
        new Error('Product search failed.'),
      );

      // The tool should not silently convert service failures into empty results.
      await expect(tool.execute({ query: 'Arabica' })).rejects.toThrow(
        'Product search failed.',
      );
    });
  });
});
