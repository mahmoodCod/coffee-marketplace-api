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

      expect(() => service.register(duplicateTool)).toThrow(
        'Tool "search_products" is already registered.',
      );

      // Ensure the original tool was not replaced.
      expect(service.get('search_products')).toBe(firstTool);
      expect(service.getAll()).toHaveLength(1);
    });

    it('should preserve the registration order of tools', () => {
      // Register tools in a specific order.
      const firstTool = createMockTool({
        name: 'search_products',
      });

      const secondTool = createMockTool({
        name: 'get_product_details',
      });

      const thirdTool = createMockTool({
        name: 'check_inventory',
      });

      service.register(firstTool);
      service.register(secondTool);
      service.register(thirdTool);

      // The registry should preserve insertion order.
      expect(service.getAll()).toEqual([firstTool, secondTool, thirdTool]);
    });

    it('should not register a duplicate tool after a failed registration', () => {
      // Register the original tool.
      const originalTool = createMockTool();
      service.register(originalTool);

      // Attempt to register another tool with the same name.
      expect(() =>
        service.register(
          createMockTool({
            description: 'Duplicate definition.',
          }),
        ),
      ).toThrow();

      // The original registration must remain unchanged.
      expect(service.getAll()).toEqual([originalTool]);
      expect(service.get('search_products')).toBe(originalTool);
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

    it('should return the exact registered tool instance', () => {
      // Verify that the registry does not clone registered tools.
      const tool = createMockTool();
      service.register(tool);

      expect(service.get(tool.name)).toBe(tool);
      expect(service.get(tool.name)?.execute).toBe(tool.execute);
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

      expect(service.getAll()).toEqual([searchTool, detailsTool]);
    });

    it('should return an empty array when no tools are registered', () => {
      // Verify the initial registry state.
      expect(service.getAll()).toEqual([]);
    });

    it('should return a new array without exposing the internal collection', () => {
      // Register a tool before retrieving the collection.
      const tool = createMockTool();
      service.register(tool);

      const tools = service.getAll();

      // Modifying the returned array must not affect the registry.
      tools.pop();

      expect(service.getAll()).toEqual([tool]);
      expect(service.has(tool.name)).toBe(true);
    });

    it('should return a fresh snapshot after new tools are registered', () => {
      // Capture the current registry contents.
      const firstTool = createMockTool();
      service.register(firstTool);

      const previousSnapshot = service.getAll();

      // Register another tool after retrieving the first snapshot.
      const secondTool = createMockTool({
        name: 'get_product_details',
      });

      service.register(secondTool);

      // The previous array remains unchanged.
      expect(previousSnapshot).toEqual([firstTool]);

      // A new retrieval includes the newly registered tool.
      expect(service.getAll()).toEqual([firstTool, secondTool]);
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

    it('should return false after checking a different tool name', () => {
      // Register one tool and verify that unrelated names remain absent.
      service.register(createMockTool());

      expect(service.has('search_products')).toBe(true);
      expect(service.has('get_product_details')).toBe(false);
    });
  });

  describe('getDefinitions', () => {
    it('should return tool definitions in the expected AI provider format', () => {
      // Register a tool with a complete function definition.
      const tool = createMockTool();
      service.register(tool);

      const definitions = service.getDefinitions();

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

    it('should return definitions for all registered tools', () => {
      // Register multiple tools with different definitions.
      const searchTool = createMockTool();

      const detailsTool = createMockTool({
        name: 'get_product_details',
        description: 'Retrieve product details.',
        parameters: {
          type: 'object',
          properties: {
            productId: { type: 'string' },
          },
          required: ['productId'],
          additionalProperties: false,
        },
      });

      service.register(searchTool);
      service.register(detailsTool);

      const definitions = service.getDefinitions();

      // Every registered tool should have its own function definition.
      expect(definitions).toHaveLength(2);

      expect(definitions[0].function.name).toBe('search_products');
      expect(definitions[1].function.name).toBe('get_product_details');

      expect(definitions[1].function.parameters).toEqual(
        detailsTool.parameters,
      );
    });

    it('should return an empty array when no tools are registered', () => {
      // An empty registry should produce no AI function definitions.
      expect(service.getDefinitions()).toEqual([]);
    });

    it('should preserve the registration order in tool definitions', () => {
      // Register tools in a known order.
      const firstTool = createMockTool({
        name: 'search_products',
      });

      const secondTool = createMockTool({
        name: 'get_product_details',
      });

      service.register(firstTool);
      service.register(secondTool);

      const definitions = service.getDefinitions();

      // AI provider definitions should follow registry insertion order.
      expect(definitions.map((definition) => definition.function.name)).toEqual(
        ['search_products', 'get_product_details'],
      );
    });

    it('should generate fresh definitions on subsequent calls', () => {
      // Register a tool and retrieve its initial definition.
      const tool = createMockTool();
      service.register(tool);

      const firstDefinitions = service.getDefinitions();

      // Change the returned definition object.
      firstDefinitions[0].function.name = 'modified_name';

      // A new call should be generated from the registered tool.
      const secondDefinitions = service.getDefinitions();

      expect(secondDefinitions[0].function.name).toBe('search_products');
      expect(service.get('search_products')).toBe(tool);
    });
  });
});
