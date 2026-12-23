import { ServiceUnavailableException } from '@nestjs/common';
import type OpenAI from 'openai';

import { Product } from 'src/modules/products/entities/product.entity';
import { ProductService } from 'src/modules/products/services/product.service';
import { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

import { SupportChatService } from '../services/support-chat.service';

import { ConversationLifecycleUseCase } from '../domain/application/use-cases/conversation-lifecycle.use-case';
import { ConversationHistoryUseCase } from '../domain/application/use-cases/conversation-history.use-case';
import { ConversationStateUseCase } from '../domain/application/use-cases/conversation-state.use-case';
import { GuestIdentityUseCase } from '../domain/application/use-cases/guest-identity.use-case';
import { ProductReferenceUseCase } from '../domain/application/use-cases/product-reference.use-case';

import { ToolRegistryService } from '../tools/services/tool-registry.service';
import { ToolExecutorService } from '../tools/services/tool-executor.service';

describe('SupportChatService', () => {
  let service: SupportChatService;

  const conversationId = '550e8400-e29b-41d4-a716-446655440000';

  const mockConversation = {
    id: conversationId,
  };

  const authenticatedUser = {
    sub: '650e8400-e29b-41d4-a716-446655440000',
  } as JwtPayload;

  const owner = {
    type: 'user' as const,
    id: authenticatedUser.sub,
  };

  const productServiceMock = {
    findAllForSupportChat: jest.fn(),
    findProductsByIdsForSupportChat: jest.fn(),
    searchForSupportChat: jest.fn(),
  };

  const conversationLifecycleMock = {
    create: jest.fn(),
    get: jest.fn(),
    refreshExpiration: jest.fn(),
    close: jest.fn(),
    transferOwnership: jest.fn(),
  };

  const conversationHistoryMock = {
    getHistory: jest.fn(),
    getTurn: jest.fn(),
    appendTurn: jest.fn(),
    deleteHistory: jest.fn(),
  };

  const conversationStateMock = {
    get: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  const guestIdentityMock = {
    create: jest.fn(),
    getByToken: jest.fn(),
    resolve: jest.fn(),
    refresh: jest.fn(),
  };

  const productReferenceMock = {
    create: jest.fn(),
    getByReference: jest.fn(),
    getAll: jest.fn(),
    delete: jest.fn(),
    deleteAll: jest.fn(),
    replaceAll: jest.fn(),
  };

  const toolRegistryMock = {
    getDefinitions: jest.fn(),
    get: jest.fn(),
    getAll: jest.fn(),
    has: jest.fn(),
    register: jest.fn(),
  };

  const toolExecutorMock = {
    execute: jest.fn(),
  };

  let aiCreateSpy: jest.SpyInstance;

  const mockAiResponse = (content: string) =>
    ({
      choices: [
        {
          message: {
            content,
            tool_calls: [],
          },
          finish_reason: 'stop',
        },
      ],
    }) as never;

  const createProduct = (overrides: Partial<Product> = {}): Product =>
    ({
      id: '750e8400-e29b-41d4-a716-446655440000',
      title: 'قهوه عربیکا',
      description: 'قهوه عربیکا با طعم ملایم',
      price: '250000',
      originalPrice: null,
      productType: 'coffee',
      weight: 250,
      caffeineLevel: 'medium',
      flavorNotes: ['شکلاتی'],
      originCountry: 'Brazil',
      ingredients: [],
      benefits: [],
      howToUse: 'دم‌آوری با دستگاه',
      inventory: {
        stock: 10,
        reservedStock: 0,
      },
      ...overrides,
    }) as Product;

  const getLastAiRequest = () =>
    aiCreateSpy.mock.calls[0][0] as {
      messages: Array<{
        role: string;
        content?: string;
      }>;
    };

  const getCustomerMessage = () => {
    const request = getLastAiRequest();

    return request.messages.find(
      (item) =>
        item.role === 'user' &&
        typeof item.content === 'string' &&
        item.content.includes('Customer question:'),
    );
  };

  beforeEach(() => {
    // Reset mock implementations and call history to isolate every test.
    jest.resetAllMocks();

    // Set default product service responses.
    productServiceMock.findAllForSupportChat.mockResolvedValue([]);
    productServiceMock.findProductsByIdsForSupportChat.mockResolvedValue([]);
    productServiceMock.searchForSupportChat.mockResolvedValue([]);

    // Set default conversation lifecycle responses.
    conversationLifecycleMock.create.mockResolvedValue(mockConversation);
    conversationLifecycleMock.get.mockResolvedValue(mockConversation);
    conversationLifecycleMock.refreshExpiration.mockResolvedValue(undefined);

    // Set default conversation history responses.
    conversationHistoryMock.getHistory.mockResolvedValue([]);
    conversationHistoryMock.getTurn.mockResolvedValue(null);
    conversationHistoryMock.appendTurn.mockResolvedValue(undefined);

    // Set default conversation state responses.
    conversationStateMock.get.mockResolvedValue(null);
    conversationStateMock.update.mockResolvedValue(undefined);

    // Set default product reference responses.
    productReferenceMock.getAll.mockResolvedValue([]);
    productReferenceMock.replaceAll.mockResolvedValue(undefined);

    // Set default tool registry and executor responses.
    toolRegistryMock.getDefinitions.mockReturnValue([]);

    toolExecutorMock.execute.mockResolvedValue({
      success: true,
      productIds: [],
      count: 0,
      products: [],
    });

    // Create a fresh service instance for every test.
    service = new SupportChatService(
      productServiceMock as unknown as ProductService,
      conversationLifecycleMock as unknown as ConversationLifecycleUseCase,
      conversationHistoryMock as unknown as ConversationHistoryUseCase,
      conversationStateMock as unknown as ConversationStateUseCase,
      guestIdentityMock as unknown as GuestIdentityUseCase,
      productReferenceMock as unknown as ProductReferenceUseCase,
      toolRegistryMock as unknown as ToolRegistryService,
      toolExecutorMock as unknown as ToolExecutorService,
    );

    // Access the private AI client only for unit testing.
    const aiClient = (service as unknown as { ai: OpenAI }).ai;

    aiCreateSpy = jest.spyOn(aiClient.chat.completions, 'create');

    aiCreateSpy.mockResolvedValue(mockAiResponse('پاسخ آزمایشی چت‌بات'));
  });

  describe('sendMessage', () => {
    it('should retrieve all products for a general catalog question', async () => {
      productServiceMock.findAllForSupportChat.mockResolvedValue([]);

      const result = await service.sendMessage(
        'چه محصولاتی در فروشگاه هست؟',
        undefined,
        authenticatedUser,
      );

      expect(productServiceMock.findAllForSupportChat).toHaveBeenCalledTimes(1);
      expect(toolExecutorMock.execute).not.toHaveBeenCalled();

      expect(result.reply).toContain('هنوز محصولی');
      expect(result.conversationId).toBe(conversationId);

      expect(aiCreateSpy).not.toHaveBeenCalled();
      expect(conversationHistoryMock.appendTurn).toHaveBeenCalledTimes(1);
    });

    it('should recognize a casual request to list all products', async () => {
      productServiceMock.findAllForSupportChat.mockResolvedValue([]);

      await service.sendMessage(
        'لیست خودت بهم بده',
        undefined,
        authenticatedUser,
      );

      expect(productServiceMock.findAllForSupportChat).toHaveBeenCalledTimes(1);
      expect(toolExecutorMock.execute).not.toHaveBeenCalled();
    });

    it('should recognize casual Persian catalog questions without ASCII word boundaries', async () => {
      productServiceMock.findAllForSupportChat.mockResolvedValue([]);

      await service.sendMessage(
        'توی فروشگاه من چیه',
        undefined,
        authenticatedUser,
      );

      expect(productServiceMock.findAllForSupportChat).toHaveBeenCalledTimes(1);
      expect(toolExecutorMock.execute).not.toHaveBeenCalled();
    });

    it('should recognize short what-do-you-have catalog questions', async () => {
      productServiceMock.findAllForSupportChat.mockResolvedValue([]);

      await service.sendMessage('چی دارید', undefined, authenticatedUser);

      expect(productServiceMock.findAllForSupportChat).toHaveBeenCalledTimes(1);
      expect(toolExecutorMock.execute).not.toHaveBeenCalled();
    });

    it('should search for products when the customer asks a specific question', async () => {
      const product = createProduct();

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [],
        productIds: [product.id],
      });

      productServiceMock.findProductsByIdsForSupportChat.mockResolvedValue([
        product,
      ]);

      const result = await service.sendMessage(
        'آیا قهوه عربیکا دارید؟',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledWith(
        'search_products',
        JSON.stringify({ query: 'آیا قهوه عربیکا دارید؟' }),
      );

      expect(
        productServiceMock.findProductsByIdsForSupportChat,
      ).toHaveBeenCalledWith([product.id]);

      expect(productServiceMock.findAllForSupportChat).not.toHaveBeenCalled();

      expect(result.reply).toBe('پاسخ آزمایشی چت‌بات');
      expect(result.conversationId).toBe(conversationId);
    });

    it('should pass tool execution failures to the AI model', async () => {
      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_search_products_failure',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse('در حال حاضر امکان جستجوی محصولات وجود ندارد.'),
        );

      toolExecutorMock.execute.mockResolvedValue({
        success: false,
        error: 'Tool execution failed',
      });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(1);
      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string;
          tool_call_id?: string;
        }>;
      };

      const toolMessage = secondAiRequest.messages.find(
        (message) =>
          message.role === 'tool' &&
          message.tool_call_id === 'call_search_products_failure',
      );

      expect(toolMessage).toBeDefined();
      expect(toolMessage?.content).toContain('"success":false');
      expect(toolMessage?.content).toContain('Tool execution failed');

      expect(result.reply).toBe('در حال حاضر امکان جستجوی محصولات وجود ندارد.');
    });

    it('should prevent executing tools beyond three tool rounds', async () => {
      const createToolCallResponse = (round: number) => ({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: `call_search_products_round_${round}`,
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: `قهوه دور ${round}`,
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      });

      aiCreateSpy
        .mockResolvedValueOnce(createToolCallResponse(1) as never)
        .mockResolvedValueOnce(createToolCallResponse(2) as never)
        .mockResolvedValueOnce(createToolCallResponse(3) as never)
        .mockResolvedValueOnce(createToolCallResponse(4) as never)
        .mockResolvedValueOnce(mockAiResponse('پاسخ نهایی آزمایشی'));

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 0,
        products: [],
      });

      await service.sendMessage('سلام', undefined, authenticatedUser);

      // Only three rounds of tool execution should be allowed.
      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(3);

      // The fourth tool-call response must not trigger another execution.
      expect(toolExecutorMock.execute).not.toHaveBeenCalledWith(
        'search_products',
        expect.stringContaining('دور 4'),
      );

      // Three tool rounds, one rejected tool-call response, and one final response.
      expect(aiCreateSpy).toHaveBeenCalledTimes(5);
    });

    it('should not expose internal product UUIDs in the AI context', async () => {
      const product = createProduct({
        id: '750e8400-e29b-41d4-a716-446655440000',
        title: 'قهوه عربیکا',
      });

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [],
        productIds: [product.id],
      });

      productServiceMock.findProductsByIdsForSupportChat.mockResolvedValue([
        product,
      ]);

      await service.sendMessage(
        'آیا قهوه عربیکا دارید؟',
        undefined,
        authenticatedUser,
      );

      const userMessage = getCustomerMessage();

      expect(userMessage).toBeDefined();
      expect(userMessage?.content).toContain('قهوه عربیکا');

      // Internal database identifiers must never be exposed to the AI model.
      expect(userMessage?.content).not.toContain(product.id);
    });

    it('should remove internal product IDs from tool results sent to the AI model', async () => {
      const internalProductId = '750e8400-e29b-41d4-a716-446655440000';

      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_search_products_001',
                  type: 'function',
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      const finalResponse = mockAiResponse('قهوه عربیکا در فروشگاه موجود است.');

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(finalResponse);

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        productIds: [internalProductId],
        products: [
          {
            id: internalProductId,
            title: 'قهوه عربیکا',
            price: 250000,
          },
        ],
      });

      await service.sendMessage(
        'سلام، لطفاً قهوه عربیکا را جستجو کن',
        undefined,
        authenticatedUser,
      );

      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string;
          tool_call_id?: string;
        }>;
      };

      const toolMessage = secondAiRequest.messages.find(
        (item) =>
          item.role === 'tool' &&
          item.tool_call_id === 'call_search_products_001',
      );

      expect(toolMessage).toBeDefined();

      // Internal product IDs must not be included in the tool response sent to AI.
      expect(toolMessage?.content).not.toContain(internalProductId);

      // Customer-safe tool information must remain available to the AI model.
      expect(toolMessage?.content).toContain('قهوه عربیکا');
      expect(toolMessage?.content).toContain('"success":true');
      expect(toolMessage?.content).toContain('"count":1');

      expect(toolMessage?.content).not.toContain('"productIds"');
    });

    it('should prevent executing more than five tool calls per request', async () => {
      const toolCalls = Array.from({ length: 6 }, (_, index) => ({
        id: `call_search_products_${index + 1}`,
        type: 'function' as const,
        function: {
          name: 'search_products',
          arguments: JSON.stringify({
            query: `قهوه ${index + 1}`,
          }),
        },
      }));

      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: toolCalls,
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(mockAiResponse('پاسخ نهایی آزمایشی'));

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 0,
        products: [],
      });

      await service.sendMessage('سلام', undefined, authenticatedUser);

      // Only five tool calls should be executed.
      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(5);

      // The AI model should receive the final response request.
      expect(aiCreateSpy).toHaveBeenCalledTimes(2);
    });

    it('should provide registered tool definitions to the AI model', async () => {
      const registeredTools = [
        {
          type: 'function',
          function: {
            name: 'search_products',
            description: 'Search active products in the marketplace.',
            parameters: {
              type: 'object',
              properties: {
                query: {
                  type: 'string',
                  description: 'The customer product search query.',
                },
              },
              required: ['query'],
              additionalProperties: false,
            },
          },
        },
      ];

      toolRegistryMock.getDefinitions.mockReturnValue(registeredTools);

      aiCreateSpy.mockResolvedValueOnce(
        mockAiResponse('سلام، چطور می‌توانم کمکتان کنم؟'),
      );

      await service.sendMessage('سلام', undefined, authenticatedUser);

      expect(aiCreateSpy).toHaveBeenCalledTimes(1);

      const aiRequest = aiCreateSpy.mock.calls[0][0] as {
        tools?: Array<{
          type: string;
          function: {
            name: string;
            description: string;
            parameters: {
              properties: Record<string, unknown>;
            };
          };
        }>;
      };

      expect(aiRequest.tools).toEqual(registeredTools);

      expect(aiRequest.tools?.[0].function.name).toBe('search_products');

      expect(
        aiRequest.tools?.[0].function.parameters.properties,
      ).toHaveProperty('query');
    });

    it('should handle an empty registered tools list', async () => {
      toolRegistryMock.getDefinitions.mockReturnValue([]);

      aiCreateSpy.mockResolvedValueOnce(
        mockAiResponse('سلام، چطور می‌توانم کمکتان کنم؟'),
      );

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolRegistryMock.getDefinitions).toHaveBeenCalled();

      expect(aiCreateSpy).toHaveBeenCalledTimes(1);

      const aiRequest = aiCreateSpy.mock.calls[0][0] as {
        tools?: unknown[];
      };

      // No tool definitions should be sent when the registry is empty.
      expect(aiRequest.tools ?? []).toHaveLength(0);

      expect(result.reply).toBe('سلام، چطور می‌توانم کمکتان کنم؟');

      expect(toolExecutorMock.execute).not.toHaveBeenCalled();
    });

    it('should create a conversation when the client does not provide one', async () => {
      await service.sendMessage('سلام', undefined, authenticatedUser);

      expect(conversationLifecycleMock.create).toHaveBeenCalledTimes(1);

      expect(conversationHistoryMock.getHistory).toHaveBeenCalledWith(
        conversationId,
        owner,
      );
    });

    it('should reuse the provided conversation id and include history in the AI request', async () => {
      const previousMessageDate = new Date('2026-12-20T10:00:00.000Z');

      conversationHistoryMock.getHistory.mockResolvedValue([
        {
          requestId: '850e8400-e29b-41d4-a716-446655440000',
          sequence: 1,
          createdAt: previousMessageDate,
          messages: [
            {
              id: '950e8400-e29b-41d4-a716-446655440000',
              conversationId,
              role: 'user',
              content: 'سلام',
              createdAt: previousMessageDate,
            },
            {
              id: 'a50e8400-e29b-41d4-a716-446655440000',
              conversationId,
              role: 'assistant',
              content: 'سلام، چطور می‌توانم کمک کنم؟',
              createdAt: previousMessageDate,
            },
          ],
        },
      ]);

      const result = await service.sendMessage(
        'سلام دوباره',
        conversationId,
        authenticatedUser,
      );

      expect(conversationLifecycleMock.get).toHaveBeenCalledWith(
        conversationId,
        owner,
      );

      expect(conversationHistoryMock.getHistory).toHaveBeenCalledWith(
        conversationId,
        owner,
      );

      expect(result.conversationId).toBe(conversationId);

      const aiRequest = getLastAiRequest();

      expect(aiRequest.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            role: 'user',
            content: 'سلام',
          }),
          expect.objectContaining({
            role: 'assistant',
            content: 'سلام، چطور می‌توانم کمک کنم؟',
          }),
        ]),
      );

      expect(conversationHistoryMock.appendTurn).toHaveBeenCalledWith(
        conversationId,
        owner,
        expect.objectContaining({
          sequence: 2,
          messages: expect.arrayContaining([
            expect.objectContaining({
              role: 'user',
              content: 'سلام دوباره',
            }),
            expect.objectContaining({
              role: 'assistant',
              content: 'پاسخ آزمایشی چت‌بات',
            }),
          ]),
        }),
      );
    });

    it('should include out-of-stock products in the AI context', async () => {
      const outOfStockProduct = createProduct({
        inventory: {
          stock: 0,
          reservedStock: 0,
        } as Product['inventory'],
      });

      productServiceMock.findAllForSupportChat.mockResolvedValue([
        outOfStockProduct,
      ]);

      await service.sendMessage(
        'چه محصولاتی در فروشگاه هست؟',
        undefined,
        authenticatedUser,
      );

      expect(aiCreateSpy).toHaveBeenCalledTimes(1);

      const userMessage = getCustomerMessage();

      expect(userMessage?.content).toContain('قهوه عربیکا');
      expect(userMessage?.content).toContain('"availableStock": 0');
      expect(userMessage?.content).toContain('"availability": "ناموجود"');
    });

    it('should mark products with positive available stock as available', async () => {
      const availableProduct = createProduct({
        title: 'قهوه روبوستا',
        description: 'قهوه روبوستا با کافئین بالا',
        price: '180000',
        originalPrice: '200000',
        inventory: {
          stock: 12,
          reservedStock: 2,
        } as Product['inventory'],
      });

      productServiceMock.findAllForSupportChat.mockResolvedValue([
        availableProduct,
      ]);

      await service.sendMessage(
        'چه محصولاتی در فروشگاه هست؟',
        undefined,
        authenticatedUser,
      );

      const userMessage = getCustomerMessage();

      expect(userMessage?.content).toContain('قهوه روبوستا');
      expect(userMessage?.content).toContain('"price": 180000');
      expect(userMessage?.content).toContain('"originalPrice": 200000');
      expect(userMessage?.content).toContain('"stock": 12');
      expect(userMessage?.content).toContain('"reservedStock": 2');
      expect(userMessage?.content).toContain('"availableStock": 10');
      expect(userMessage?.content).toContain('"availability": "موجود"');
    });

    it('should prevent available stock from becoming negative when reserved stock exceeds total stock', async () => {
      const overReservedProduct = createProduct({
        title: 'قهوه عربیکا',
        inventory: {
          stock: 5,
          reservedStock: 8,
        } as Product['inventory'],
      });

      productServiceMock.findAllForSupportChat.mockResolvedValue([
        overReservedProduct,
      ]);

      await service.sendMessage(
        'چه محصولاتی در فروشگاه هست؟',
        undefined,
        authenticatedUser,
      );

      const userMessage = getCustomerMessage();

      // Available stock must never be negative, even when reservations exceed stock.
      expect(userMessage?.content).toContain('"stock": 5');
      expect(userMessage?.content).toContain('"reservedStock": 8');
      expect(userMessage?.content).toContain('"availableStock": 0');
      expect(userMessage?.content).toContain('"availability": "ناموجود"');
    });

    it('should treat missing inventory as unknown availability', async () => {
      const productWithoutInventory = createProduct({
        title: 'قهوه ترک',
        description: 'قهوه ترک سنتی',
        price: '150000',
        originalPrice: null,
        inventory: undefined,
      });

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [],
        productIds: [productWithoutInventory.id],
      });

      productServiceMock.findProductsByIdsForSupportChat.mockResolvedValue([
        productWithoutInventory,
      ]);

      await service.sendMessage(
        'آیا قهوه ترک دارید؟',
        undefined,
        authenticatedUser,
      );

      const userMessage = getCustomerMessage();

      expect(userMessage?.content).toContain('قهوه ترک');
      expect(userMessage?.content).toContain('"stock": null');
      expect(userMessage?.content).toContain('"reservedStock": null');
      expect(userMessage?.content).toContain('"availableStock": null');

      expect(userMessage?.content).toContain(
        '"availability": "وضعیت موجودی نامشخص است"',
      );
    });

    it('should tell the AI that no matching products were found for specific searches', async () => {
      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 0,
        products: [],
        productIds: [],
      });

      await service.sendMessage(
        'آیا قهوه اتیوپی دارید؟',
        undefined,
        authenticatedUser,
      );

      const userMessage = getCustomerMessage();

      expect(userMessage?.content).toContain(
        'A product search was performed, but no matching products were found.',
      );
    });

    it('should instruct the AI to list provided out-of-stock products in the catalog', async () => {
      const outOfStockProduct = createProduct({
        inventory: {
          stock: 0,
          reservedStock: 0,
        } as Product['inventory'],
      });

      productServiceMock.findAllForSupportChat.mockResolvedValue([
        outOfStockProduct,
      ]);

      await service.sendMessage(
        'چه محصولاتی در فروشگاه هست؟',
        undefined,
        authenticatedUser,
      );

      const aiRequest = getLastAiRequest();

      const systemMessage = aiRequest.messages.find(
        (item) => item.role === 'system',
      );

      expect(systemMessage?.content).toContain(
        'A product with zero available stock still exists in the catalog.',
      );

      expect(systemMessage?.content).toContain(
        'Never claim that the catalog is empty when product information is provided.',
      );

      expect(systemMessage?.content).toContain(
        'List every provided product when answering catalog questions.',
      );
    });

    it('should return a service unavailable error when AI returns an empty response', async () => {
      aiCreateSpy.mockResolvedValue(mockAiResponse('   '));

      await expect(
        service.sendMessage('سلام', undefined, authenticatedUser),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);

      expect(conversationHistoryMock.appendTurn).not.toHaveBeenCalled();
    });

    it('should handle local AI connection errors', async () => {
      aiCreateSpy.mockRejectedValue(new Error('LM Studio connection refused'));

      await expect(
        service.sendMessage('سلام', undefined, authenticatedUser),
      ).rejects.toThrow(
        'The support chatbot is temporarily unavailable. Please try again later.',
      );
    });

    it('should wrap unexpected non-error failures as service unavailable', async () => {
      aiCreateSpy.mockRejectedValue('unexpected failure');

      await expect(
        service.sendMessage('سلام', undefined, authenticatedUser),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('should handle unknown tool execution requests safely', async () => {
      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_unknown_tool_001',
                  type: 'function' as const,
                  function: {
                    name: 'unknown_tool',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse('در حال حاضر امکان انجام این درخواست وجود ندارد.'),
        );

      toolExecutorMock.execute.mockResolvedValue({
        success: false,
        error: 'Unknown tool',
      });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledWith(
        'unknown_tool',
        expect.any(String),
      );

      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string;
          tool_call_id?: string;
        }>;
      };

      const toolMessage = secondAiRequest.messages.find(
        (message) =>
          message.role === 'tool' &&
          message.tool_call_id === 'call_unknown_tool_001',
      );

      expect(toolMessage).toBeDefined();
      expect(toolMessage?.content).toContain('"success":false');
      expect(result.reply).toBe(
        'در حال حاضر امکان انجام این درخواست وجود ندارد.',
      );
    });

    it('should safely handle invalid JSON tool arguments', async () => {
      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_invalid_arguments_001',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: '{"query": ',
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse('متأسفانه پردازش درخواست شما امکان‌پذیر نشد.'),
        );

      toolExecutorMock.execute.mockResolvedValue({
        success: false,
        error: 'Invalid JSON arguments',
      });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledWith(
        'search_products',
        '{"query": ',
      );

      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string;
          tool_call_id?: string;
        }>;
      };

      const toolMessage = secondAiRequest.messages.find(
        (message) =>
          message.role === 'tool' &&
          message.tool_call_id === 'call_invalid_arguments_001',
      );

      expect(toolMessage).toBeDefined();
      expect(toolMessage?.content).toContain('"success":false');

      expect(result.reply).toBe('متأسفانه پردازش درخواست شما امکان‌پذیر نشد.');
    });

    it('should execute multiple tool calls and preserve their call IDs', async () => {
      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_search_products_001',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
                {
                  id: 'call_search_products_002',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه روبوستا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse('قهوه عربیکا و روبوستا در فروشگاه بررسی شدند.'),
        );

      toolExecutorMock.execute
        .mockResolvedValueOnce({
          success: true,
          count: 1,
          products: [{ title: 'قهوه عربیکا', price: 250000 }],
        })
        .mockResolvedValueOnce({
          success: true,
          count: 1,
          products: [{ title: 'قهوه روبوستا', price: 300000 }],
        });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(2);

      expect(toolExecutorMock.execute).toHaveBeenNthCalledWith(
        1,
        'search_products',
        JSON.stringify({ query: 'قهوه عربیکا' }),
      );

      expect(toolExecutorMock.execute).toHaveBeenNthCalledWith(
        2,
        'search_products',
        JSON.stringify({ query: 'قهوه روبوستا' }),
      );

      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string;
          tool_call_id?: string;
        }>;
      };

      const toolMessages = secondAiRequest.messages.filter(
        (message) => message.role === 'tool',
      );

      expect(toolMessages).toHaveLength(2);

      expect(toolMessages.map((message) => message.tool_call_id)).toEqual([
        'call_search_products_001',
        'call_search_products_002',
      ]);

      expect(toolMessages[0].content).toContain('قهوه عربیکا');
      expect(toolMessages[1].content).toContain('قهوه روبوستا');

      expect(result.reply).toBe('قهوه عربیکا و روبوستا در فروشگاه بررسی شدند.');
    });

    it('should preserve the assistant tool call message in the next AI request', async () => {
      const toolCallId = 'call_search_products_history_001';

      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: toolCallId,
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse('نتیجه جستجوی قهوه عربیکا دریافت شد.'),
        );

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [
          {
            title: 'قهوه عربیکا',
            price: 250000,
          },
        ],
      });

      await service.sendMessage('سلام', undefined, authenticatedUser);

      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type: string;
            function: {
              name: string;
              arguments: string;
            };
          }>;
        }>;
      };

      const assistantToolCallMessage = secondAiRequest.messages.find(
        (message) =>
          message.role === 'assistant' &&
          message.tool_calls?.some((toolCall) => toolCall.id === toolCallId),
      );

      expect(assistantToolCallMessage).toBeDefined();

      expect(assistantToolCallMessage?.tool_calls?.[0]).toMatchObject({
        id: toolCallId,
        type: 'function',
        function: {
          name: 'search_products',
          arguments: JSON.stringify({
            query: 'قهوه عربیکا',
          }),
        },
      });

      // The matching tool result must follow the assistant tool call.
      const assistantIndex = secondAiRequest.messages.indexOf(
        assistantToolCallMessage!,
      );

      const toolMessageIndex = secondAiRequest.messages.findIndex(
        (message) =>
          message.role === 'tool' && message.content?.includes('قهوه عربیکا'),
      );

      expect(toolMessageIndex).toBeGreaterThan(assistantIndex);
    });

    it('should handle mixed successful and failed tool calls in the same round', async () => {
      const successfulCallId = 'call_success_001';
      const failedCallId = 'call_failure_001';

      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: successfulCallId,
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
                {
                  id: failedCallId,
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه روبوستا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse(
            'نتیجه جستجوی عربیکا دریافت شد؛ جستجوی روبوستا ناموفق بود.',
          ),
        );

      toolExecutorMock.execute
        .mockResolvedValueOnce({
          success: true,
          count: 1,
          products: [
            {
              title: 'قهوه عربیکا',
              price: 250000,
            },
          ],
        })
        .mockResolvedValueOnce({
          success: false,
          error: 'Product search temporarily unavailable',
        });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(2);
      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        messages: Array<{
          role: string;
          content?: string;
          tool_call_id?: string;
        }>;
      };

      const successfulToolMessage = secondAiRequest.messages.find(
        (message) =>
          message.role === 'tool' && message.tool_call_id === successfulCallId,
      );

      const failedToolMessage = secondAiRequest.messages.find(
        (message) =>
          message.role === 'tool' && message.tool_call_id === failedCallId,
      );

      // The successful tool result must remain available to the AI model.
      expect(successfulToolMessage).toBeDefined();
      expect(successfulToolMessage?.content).toContain('"success":true');
      expect(successfulToolMessage?.content).toContain('قهوه عربیکا');

      // The failed tool result must also be reported without hiding the success.
      expect(failedToolMessage).toBeDefined();
      expect(failedToolMessage?.content).toContain('"success":false');
      expect(failedToolMessage?.content).toContain(
        'Product search temporarily unavailable',
      );

      expect(result.reply).toBe(
        'نتیجه جستجوی عربیکا دریافت شد؛ جستجوی روبوستا ناموفق بود.',
      );
    });

    it('should include registered tool definitions in subsequent AI requests', async () => {
      const registeredTools = [
        {
          type: 'function',
          function: {
            name: 'search_products',
            description: 'Search active marketplace products.',
            parameters: {
              type: 'object',
              properties: {
                query: {
                  type: 'string',
                },
              },
              required: ['query'],
              additionalProperties: false,
            },
          },
        },
      ];

      toolRegistryMock.getDefinitions.mockReturnValue(registeredTools);

      const firstToolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_search_round_001',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      const secondToolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_search_round_002',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه روبوستا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(firstToolCallResponse as never)
        .mockResolvedValueOnce(secondToolCallResponse as never)
        .mockResolvedValueOnce(
          mockAiResponse('اطلاعات محصولات با موفقیت بررسی شد.'),
        );

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [],
      });

      await service.sendMessage('سلام', undefined, authenticatedUser);

      expect(aiCreateSpy).toHaveBeenCalledTimes(3);

      const secondAiRequest = aiCreateSpy.mock.calls[1][0] as {
        tools?: unknown[];
      };

      const thirdAiRequest = aiCreateSpy.mock.calls[2][0] as {
        tools?: unknown[];
      };

      // Tool definitions must remain available throughout the tool execution flow.
      expect(secondAiRequest.tools).toEqual(registeredTools);
      expect(thirdAiRequest.tools).toEqual(registeredTools);

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(2);
    });

    it('should return the final AI response after multiple tool execution rounds', async () => {
      const createToolCallResponse = (callId: string, query: string) => ({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: callId,
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({ query }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      });

      aiCreateSpy
        .mockResolvedValueOnce(
          createToolCallResponse(
            'call_first_round_001',
            'قهوه عربیکا',
          ) as never,
        )
        .mockResolvedValueOnce(
          createToolCallResponse(
            'call_second_round_001',
            'قهوه روبوستا',
          ) as never,
        )
        .mockResolvedValueOnce(
          mockAiResponse('قهوه عربیکا و روبوستا هر دو در نتایج بررسی شدند.'),
        );

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [],
      });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(2);
      expect(aiCreateSpy).toHaveBeenCalledTimes(3);

      expect(result.reply).toBe(
        'قهوه عربیکا و روبوستا هر دو در نتایج بررسی شدند.',
      );
    });

    it('should reject an empty AI response after successful tool execution', async () => {
      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_empty_final_response_001',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [],
              },
              finish_reason: 'stop',
            },
          ],
        } as never);

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [
          {
            title: 'قهوه عربیکا',
            price: 250000,
          },
        ],
      });

      await expect(
        service.sendMessage('سلام', undefined, authenticatedUser),
      ).rejects.toThrow(ServiceUnavailableException);

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(1);
      expect(aiCreateSpy).toHaveBeenCalledTimes(2);
    });

    it('should stop tool execution when the AI returns a normal text response', async () => {
      const toolCallResponse = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_final_text_001',
                  type: 'function' as const,
                  function: {
                    name: 'search_products',
                    arguments: JSON.stringify({
                      query: 'قهوه عربیکا',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      };

      const finalResponse = mockAiResponse('قهوه عربیکا در فروشگاه موجود است.');

      aiCreateSpy
        .mockResolvedValueOnce(toolCallResponse as never)
        .mockResolvedValueOnce(finalResponse);

      toolExecutorMock.execute.mockResolvedValue({
        success: true,
        count: 1,
        products: [
          {
            title: 'قهوه عربیکا',
            price: 250000,
          },
        ],
      });

      const result = await service.sendMessage(
        'سلام',
        undefined,
        authenticatedUser,
      );

      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(1);
      expect(aiCreateSpy).toHaveBeenCalledTimes(2);

      expect(result.reply).toBe('قهوه عربیکا در فروشگاه موجود است.');

      // A normal text response must terminate the tool execution flow.
      expect(toolExecutorMock.execute).toHaveBeenCalledTimes(1);
    });
  });
});
