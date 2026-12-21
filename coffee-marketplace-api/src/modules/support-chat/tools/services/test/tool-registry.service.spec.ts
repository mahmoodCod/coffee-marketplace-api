import { SupportTool } from '../../interfaces/support-tool.interface';
import { ToolRegistryService } from '../tool-registry.service';

describe('ToolRegistryService', () => {
  let service: ToolRegistryService;

  // Create a reusable mock tool for registry tests.
  const createMockTool = (
    overrides: Partial<SupportTool> = {},
  ): SupportTool => ({
    name: 'search_products',
    description: 'Search marketplace products.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    execute: jest.fn().mockResolvedValue({
      success: true,
      products: [],
    }),
    ...overrides,
  });

  beforeEach(() => {
    // Create a fresh registry for every test.
    service = new ToolRegistryService();
  });

  describe('register', () => {
    it('should register a new tool', () => {
      // Register a valid mock tool.
      const tool = createMockTool();

      service.register(tool);

      // Verify that the registered tool can be retrieved.
      expect(service.get('search_products')).toBe(tool);
    });

    it('should reject duplicate tool names', () => {
      // Register the first tool with a specific name.
      const firstTool = createMockTool();
      service.register(firstTool);

      // Create another tool using the same name.
      const duplicateTool = createMockTool({
        description: 'A duplicate product search tool.',
      });

      // Verify that duplicate registration is rejected.
      expect(() => service.register(duplicateTool)).toThrow(
        'Tool "search_products" is already registered.',
      );

      // Ensure the original tool was not replaced.
      expect(service.get('search_products')).toBe(firstTool);
    });
  });

  describe('get', () => {
    it('should return a registered tool by name', () => {
      // Register a tool before retrieving it.
      const tool = createMockTool();
      service.register(tool);

      expect(service.get('search_products')).toBe(tool);
    });

    it('should return undefined for an unregistered tool', () => {
      // Query the registry using a name that does not exist.
      expect(service.get('unknown_tool')).toBeUndefined();
    });
  });

  describe('getAll', () => {
    it('should return all registered tools', () => {
      // Register multiple tools with different names.
      const searchTool = createMockTool();

      const detailsTool = createMockTool({
        name: 'get_product_details',
        description: 'Retrieve product details.',
      });

      service.register(searchTool);
      service.register(detailsTool);

      // Verify that all registered tools are returned in insertion order.
      expect(service.getAll()).toEqual([searchTool, detailsTool]);
    });

    it('should return an empty array when no tools are registered', () => {
      // Verify the initial registry state.
      expect(service.getAll()).toEqual([]);
    });
  });

  describe('has', () => {
    it('should return true when a tool is registered', () => {
      // Register a tool and check its existence.
      service.register(createMockTool());

      expect(service.has('search_products')).toBe(true);
    });

    it('should return false when a tool is not registered', () => {
      // Check the registry for a tool that does not exist.
      expect(service.has('unknown_tool')).toBe(false);
    });
  });

  describe('getDefinitions', () => {
    it('should return tool definitions in the expected AI provider format', () => {
      // Register a tool with a complete function definition.
      const tool = createMockTool();
      service.register(tool);

      const definitions = service.getDefinitions();

      // Verify the function definition structure expected by AI providers.
      expect(definitions).toEqual([
        {
          type: 'function',
          function: {
            name: 'search_products',
            description: 'Search marketplace products.',
            parameters: tool.parameters,
          },
        },
      ]);
    });

    it('should return an empty array when no tools are registered', () => {
      // An empty registry should produce no AI function definitions.
      expect(service.getDefinitions()).toEqual([]);
    });
  });
});
