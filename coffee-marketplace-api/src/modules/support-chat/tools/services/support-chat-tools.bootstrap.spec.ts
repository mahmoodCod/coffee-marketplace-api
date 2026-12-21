
import { ToolRegistryService } from '../../tools/services/tool-registry.service';
import { SearchProductsTool } from '../search-products.tool';
import { SupportChatToolsBootstrap } from '../support-chat-tools.bootstrap';

describe('SupportChatToolsBootstrap', () => {
  let bootstrap: SupportChatToolsBootstrap;

  // Mock the registry to isolate bootstrap behavior from actual registration.
  const mockToolRegistry = {
    register: jest.fn(),
  };

  // Create a mock search tool without requiring ProductService dependencies.
  const mockSearchProductsTool = {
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
    execute: jest.fn(),
  };

  beforeEach(() => {
    // Reset mock history and behavior before each test.
    jest.clearAllMocks();

    bootstrap = new SupportChatToolsBootstrap(
      mockToolRegistry as unknown as ToolRegistryService,
      mockSearchProductsTool as unknown as SearchProductsTool,
    );
  });

  describe('onModuleInit', () => {
    it('should register the search products tool during module initialization', () => {
      // Trigger the lifecycle hook manually.
      bootstrap.onModuleInit();

      // Verify that the search tool is registered exactly once.
      expect(mockToolRegistry.register).toHaveBeenCalledTimes(1);
      expect(mockToolRegistry.register).toHaveBeenCalledWith(
        mockSearchProductsTool,
      );
    });

    it('should register the exact injected tool instance', () => {
      // Initialize the bootstrap provider.
      bootstrap.onModuleInit();

      // Ensure the registry receives the injected instance without replacement.
      const registeredTool = mockToolRegistry.register.mock.calls[0][0];

      expect(registeredTool).toBe(mockSearchProductsTool);
    });

    it('should propagate registration errors', () => {
      // Simulate a registry failure during application initialization.
      mockToolRegistry.register.mockImplementation(() => {
        throw new Error('Tool registration failed.');
      });

      // Verify that initialization does not silently ignore registration errors.
      expect(() => bootstrap.onModuleInit()).toThrow(
        'Tool registration failed.',
      );
    });
  });
});
