import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
  RequestTimeoutException,
} from '@nestjs/common';
import { ToolExecutorService } from '../tool-executor.service';
import { ToolRegistryService } from '../tool-registry.service';

describe('ToolExecutorService', () => {
  let service: ToolExecutorService;

  // Mock the tool registry to isolate executor behavior from other services.
  const mockToolRegistry = {
    get: jest.fn(),
  };

  // Define a valid tool schema used by argument validation tests.
  const validTool = {
    name: 'search_products',
    description: 'Search marketplace products.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    execute: jest.fn(),
  };

  beforeEach(() => {
    // Reset mocks before each test to prevent state leakage.
    jest.clearAllMocks();

    service = new ToolExecutorService(
      mockToolRegistry as unknown as ToolRegistryService,
    );

    // Register the valid mock tool by default.
    mockToolRegistry.get.mockReturnValue(validTool);
  });

  afterEach(() => {
    // Restore real timers to avoid affecting unrelated tests.
    jest.useRealTimers();
  });

  describe('tool registration', () => {
    it('should reject an unregistered tool', async () => {
      // Simulate a tool name that does not exist in the registry.
      mockToolRegistry.get.mockReturnValue(undefined);

      await expect(
        service.execute('unknown_tool', '{}'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('argument validation', () => {
    it('should reject invalid JSON arguments', async () => {
      // Ensure malformed JSON is rejected before tool execution.
      await expect(
        service.execute('search_products', '{invalid-json'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should reject non-object arguments', async () => {
      // Tool arguments must be JSON objects, not arrays or primitive values.
      await expect(
        service.execute('search_products', '["coffee"]'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should not execute a tool when arguments are provided as an array', async () => {
      // Arrays are valid JSON but are not valid tool argument objects.
      const arrayArguments = JSON.stringify(['arabica']);

      await expect(
        service.execute('search_products', arrayArguments),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Array arguments must be rejected before tool execution.
      expect(validTool.execute).not.toHaveBeenCalled();
    });

    it('should reject arguments that do not match the schema', async () => {
      // The query property must be a string according to the tool schema.
      await expect(
        service.execute('search_products', '{"query":123}'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should not execute a tool when its arguments fail schema validation', async () => {
      // Provide an invalid argument type that violates the tool schema.
      const invalidArguments = JSON.stringify({
        query: 123,
      });

      await expect(
        service.execute('search_products', invalidArguments),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Invalid arguments must never reach the tool implementation.
      expect(validTool.execute).not.toHaveBeenCalled();
    });

    it('should reject arguments with additional properties', async () => {
      // Prevent callers from passing properties not explicitly defined in the schema.
      await expect(
        service.execute(
          'search_products',
          JSON.stringify({
            query: 'arabica',
            unexpected: true,
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should preserve valid arguments without coercion or mutation', async () => {
      // Define a schema that accepts a string and an optional property.
      const customTool = {
        ...validTool,
        name: 'custom_tool',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
            },
            limit: {
              type: 'integer',
              default: 10,
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
        execute: jest.fn().mockResolvedValue({
          success: true,
        }),
      };

      mockToolRegistry.get.mockReturnValue(customTool);

      const arguments_ = {
        query: 'arabica',
      };

      const originalArguments = { ...arguments_ };

      await service.execute('custom_tool', JSON.stringify(arguments_));

      // Validation must not add schema defaults or mutate input values.
      expect(arguments_).toEqual(originalArguments);

      expect(customTool.execute).toHaveBeenCalledWith({
        query: 'arabica',
      });
    });

    it('should reject arguments larger than 8 KB', async () => {
      // Generate an argument payload that exceeds the configured input limit.
      const oversizedArguments = JSON.stringify({
        query: 'a'.repeat(9 * 1024),
      });

      await expect(
        service.execute('search_products', oversizedArguments),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Verify oversized arguments never reach the tool implementation.
      expect(validTool.execute).not.toHaveBeenCalled();
    });

    it('should reject multibyte UTF-8 arguments larger than 8 KB', async () => {
      // Persian characters use multiple UTF-8 bytes, so character count
      // alone must not determine whether the payload exceeds the limit.
      const oversizedArguments = JSON.stringify({
        query: 'ق'.repeat(4100),
      });

      // Confirm the JavaScript string length is below 8 KB.
      expect(oversizedArguments.length).toBeLessThan(8 * 1024);

      // Confirm the actual UTF-8 byte size exceeds the 8 KB limit.
      expect(Buffer.byteLength(oversizedArguments, 'utf8')).toBeGreaterThan(
        8 * 1024,
      );

      await expect(
        service.execute('search_products', oversizedArguments),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Oversized input must never reach the tool implementation.
      expect(validTool.execute).not.toHaveBeenCalled();
    });

    it('should accept arguments exactly at the 8 KB size limit', async () => {
      // Create a JSON payload whose exact size is 8 KB.
      // The JSON wrapper {"query":""} occupies 12 ASCII bytes.
      const maxSizeArguments = JSON.stringify({
        query: 'a'.repeat(8 * 1024 - 12),
      });

      expect(Buffer.byteLength(maxSizeArguments, 'utf8')).toBe(8 * 1024);

      validTool.execute.mockResolvedValue({
        success: true,
        count: 1,
      });

      const result = await service.execute('search_products', maxSizeArguments);

      expect(result).toEqual({
        success: true,
        count: 1,
      });

      // Verify the boundary-sized payload reaches the tool implementation.
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should reject null arguments before tool execution', async () => {
      // Null is valid JSON but cannot be used as a tool argument object.
      await expect(
        service.execute('search_products', 'null'),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Null arguments must never reach the tool implementation.
      expect(validTool.execute).not.toHaveBeenCalled();
    });

    it.each([
      ['string', '"arabica"'],
      ['number', '123'],
      ['boolean', 'true'],
    ])(
      'should reject %s arguments before tool execution',
      async (_type, rawArguments) => {
        // Primitive JSON values must not be accepted as tool argument objects.
        await expect(
          service.execute('search_products', rawArguments),
        ).rejects.toBeInstanceOf(BadRequestException);

        // Invalid primitive arguments must never reach the tool implementation.
        expect(validTool.execute).not.toHaveBeenCalled();
      },
    );
  });

  it('should reject oversized arguments before compiling the schema', async () => {
    // Track schema compilation to ensure oversized payloads are rejected early.
    const compileSpy = jest.spyOn((service as any).ajv, 'compile');

    const oversizedArguments = JSON.stringify({
      query: 'a'.repeat(8 * 1024),
    });

    await expect(
      service.execute(validTool.name, oversizedArguments),
    ).rejects.toThrow('The tool arguments exceeded the allowed size.');

    expect(compileSpy).not.toHaveBeenCalled();
    expect(validTool.execute).not.toHaveBeenCalled();
  });

  it('should reject malformed JSON before compiling the schema', async () => {
    // Track schema compilation to verify malformed JSON is rejected early.
    const compileSpy = jest.spyOn((service as any).ajv, 'compile');

    await expect(service.execute(validTool.name, '{"query":')).rejects.toThrow(
      'The tool arguments must be valid JSON.',
    );

    expect(compileSpy).not.toHaveBeenCalled();
    expect(validTool.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['null', 'null'],
    ['array', '[]'],
    ['string', '"arabica"'],
    ['number', '123'],
    ['boolean', 'true'],
  ])(
    'should reject %s arguments before compiling the schema',
    async (_type, rawArguments) => {
      // Track schema compilation to verify non-object arguments are rejected early.
      const compileSpy = jest.spyOn((service as any).ajv, 'compile');

      await expect(
        service.execute(validTool.name, rawArguments),
      ).rejects.toThrow('The tool arguments must be a JSON object.');

      expect(compileSpy).not.toHaveBeenCalled();
      expect(validTool.execute).not.toHaveBeenCalled();
    },
  );

  it('should not create an execution timeout when argument validation fails', async () => {
    // Track timeout creation to verify validation happens before execution.
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

    try {
      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 123 })),
      ).rejects.toThrow('The tool arguments are invalid.');

      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(validTool.execute).not.toHaveBeenCalled();
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  describe('validator caching', () => {
    it('should compile a tool schema only once across multiple executions', async () => {
      // Spy on Ajv compilation to verify that compiled validators are reused.
      const compileSpy = jest.spyOn((service as any).ajv, 'compile');

      validTool.execute.mockResolvedValue({
        success: true,
        count: 1,
      });

      const arguments_ = JSON.stringify({ query: 'arabica' });

      // Execute the same registered tool twice.
      await service.execute('search_products', arguments_);
      await service.execute('search_products', arguments_);

      // The schema should be compiled only during the first execution.
      expect(compileSpy).toHaveBeenCalledTimes(1);

      // Both executions should reach the tool implementation.
      expect(validTool.execute).toHaveBeenCalledTimes(2);
    });

    it('should reject invalid schemas without executing the tool', async () => {
      // Define a tool with an invalid JSON Schema type.
      const invalidTool = {
        ...validTool,
        name: 'invalid_tool',
        parameters: {
          type: 'invalid-schema-type',
        },
      };

      mockToolRegistry.get.mockReturnValue(invalidTool);

      await expect(
        service.execute('invalid_tool', '{}'),
      ).rejects.toBeInstanceOf(InternalServerErrorException);

      // Schema compilation must fail before tool execution begins.
      expect(invalidTool.execute).not.toHaveBeenCalled();
    });

    it('should compile and cache separate validators for different tools', async () => {
      // Define a second tool with a different argument schema.
      const secondTool = {
        name: 'get_product_details',
        description: 'Get marketplace product details.',
        parameters: {
          type: 'object',
          properties: {
            productId: {
              type: 'string',
              minLength: 1,
            },
          },
          required: ['productId'],
          additionalProperties: false,
        },
        execute: jest.fn().mockResolvedValue({
          success: true,
        }),
      };

      // Return the appropriate tool for each registry lookup.
      mockToolRegistry.get.mockImplementation((toolName: string) => {
        if (toolName === 'search_products') {
          return validTool;
        }

        if (toolName === 'get_product_details') {
          return secondTool;
        }

        return undefined;
      });

      // Execute both tools using their own argument schemas.
      await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      await service.execute(
        'get_product_details',
        JSON.stringify({ productId: 'product-123' }),
      );

      // Verify that each tool has its own compiled validator.
      expect(validTool.execute).toHaveBeenCalledTimes(1);
      expect(secondTool.execute).toHaveBeenCalledTimes(1);

      // Verify that the second tool rejects arguments from the first schema.
      await expect(
        service.execute(
          'get_product_details',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(secondTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should not execute a tool when its schema compilation fails', async () => {
      // Simulate a tool with an invalid JSON Schema.
      const invalidTool = {
        ...validTool,
        name: 'invalid_schema_tool',
        parameters: {
          type: 'invalid-schema-type',
        } as any,
        execute: jest.fn().mockResolvedValue({ success: true }),
      };

      mockToolRegistry.get.mockReturnValue(invalidTool);

      await expect(
        service.execute(invalidTool.name, JSON.stringify({ query: 'arabica' })),
      ).rejects.toThrow('The registered tool has an invalid JSON Schema.');

      expect(invalidTool.execute).not.toHaveBeenCalled();
    });

    it('should reuse cached validators after argument validation failures', async () => {
      // Track schema compilation to verify that the cached validator is reused.
      const compileSpy = jest.spyOn((service as any).ajv, 'compile');

      // Ensure successful validation reaches a tool with a valid JSON result.
      validTool.execute.mockResolvedValue({
        success: true,
        count: 1,
      });

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 123 })),
      ).rejects.toThrow('The tool arguments are invalid.');

      // The validator should be compiled even when validation fails.
      expect(compileSpy).toHaveBeenCalledTimes(1);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).resolves.toEqual({
        success: true,
        count: 1,
      });

      // The previously compiled validator must be reused.
      expect(compileSpy).toHaveBeenCalledTimes(1);
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('tool execution', () => {
    it('should execute a valid tool and return its result', async () => {
      // Arrange a successful tool response.
      const expectedResult = {
        success: true,
        count: 1,
      };

      validTool.execute.mockResolvedValue(expectedResult);

      // Execute the tool with valid arguments.
      const result = await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      // Verify the result and the arguments passed to the tool.
      expect(result).toEqual(expectedResult);
      expect(validTool.execute).toHaveBeenCalledWith({
        query: 'arabica',
      });
    });

    it('should clear the execution timeout after successful completion', async () => {
      // Track timeout creation and cleanup to prevent lingering timers.
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
      const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');

      validTool.execute.mockResolvedValue({
        success: true,
        count: 1,
      });

      await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      // Ensure the executor created and subsequently cleared its timeout.
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

      const timeoutHandle = setTimeoutSpy.mock.results[0].value;

      expect(clearTimeoutSpy).toHaveBeenCalledWith(timeoutHandle);

      setTimeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
    });

    it('should convert tool execution errors into internal server errors', async () => {
      // Simulate an internal failure inside the tool implementation.
      validTool.execute.mockRejectedValue(new Error('Internal database error'));

      // Ensure internal errors are wrapped before leaving the executor.
      await expect(
        service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('should not expose internal tool errors to the caller', async () => {
      // Simulate an internal error containing sensitive implementation details.
      validTool.execute.mockRejectedValue(
        new Error('Database connection failed: sensitive credentials'),
      );

      try {
        await service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        );

        fail('Expected tool execution to throw an internal server error.');
      } catch (error) {
        expect(error).toBeInstanceOf(InternalServerErrorException);

        // Ensure internal implementation details are not exposed.
        expect((error as InternalServerErrorException).message).toBe(
          'The requested support tool could not be executed.',
        );

        expect((error as Error).message).not.toContain('sensitive credentials');
      }
    });

    it('should reject multibyte UTF-8 outputs larger than 32 KB', async () => {
      // Create an output containing multibyte Persian characters.
      const expectedResult = {
        data: 'ق'.repeat(16_400),
      };

      const serializedResult = JSON.stringify(expectedResult);

      // Character count remains below the 32 KB limit.
      expect(serializedResult.length).toBeLessThan(32 * 1024);

      // Actual UTF-8 byte size exceeds the configured output limit.
      expect(Buffer.byteLength(serializedResult, 'utf8')).toBeGreaterThan(
        32 * 1024,
      );

      validTool.execute.mockResolvedValue(expectedResult);

      await expect(
        service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(InternalServerErrorException);

      // Oversized output must be rejected after tool execution.
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });
  });

  it('should reject tools that exceed the execution time limit', async () => {
    // Use fake timers to test the timeout without waiting 15 real seconds.
    jest.useFakeTimers();

    // Simulate a tool operation that never resolves.
    validTool.execute.mockImplementation(() => new Promise(() => undefined));

    const execution = service.execute(
      'search_products',
      JSON.stringify({ query: 'arabica' }),
    );

    // Attach the rejection handler before advancing the fake timers.
    const rejectionAssertion = expect(execution).rejects.toBeInstanceOf(
      RequestTimeoutException,
    );

    // Advance time until the configured execution timeout is reached.
    await jest.advanceTimersByTimeAsync(15_000);

    // Verify that the executor rejects the timed-out operation.
    await rejectionAssertion;
  });

  it('should clear the execution timeout after timeout rejection', async () => {
    // Use fake timers to simulate the execution timeout without waiting.
    jest.useFakeTimers();

    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');

    // Simulate a tool operation that never resolves.
    validTool.execute.mockImplementation(() => new Promise(() => undefined));

    const execution = service.execute(
      'search_products',
      JSON.stringify({ query: 'arabica' }),
    );

    // Attach the rejection assertion before advancing timers.
    const rejectionAssertion = expect(execution).rejects.toBeInstanceOf(
      RequestTimeoutException,
    );

    // Trigger the configured 15-second execution timeout.
    await jest.advanceTimersByTimeAsync(15_000);

    await rejectionAssertion;

    // Verify that the finally block clears the timeout handle.
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    clearTimeoutSpy.mockRestore();
  });

  it('should preserve internal server exceptions thrown by a tool', async () => {
    // Simulate a tool intentionally throwing a NestJS internal server error.
    const toolError = new InternalServerErrorException(
      'Tool dependency is temporarily unavailable.',
    );

    validTool.execute.mockRejectedValue(toolError);

    await expect(
      service.execute('search_products', JSON.stringify({ query: 'arabica' })),
    ).rejects.toBe(toolError);

    // Verify the original exception is preserved without wrapping.
    expect(validTool.execute).toHaveBeenCalledTimes(1);
  });

  it('should preserve timeout exceptions thrown by a tool', async () => {
    // Simulate a tool that independently reports a timeout condition.
    const toolError = new RequestTimeoutException(
      'The external service did not respond in time.',
    );

    validTool.execute.mockRejectedValue(toolError);

    await expect(
      service.execute('search_products', JSON.stringify({ query: 'arabica' })),
    ).rejects.toBe(toolError);

    // Verify the original timeout exception is preserved.
    expect(validTool.execute).toHaveBeenCalledTimes(1);
  });

  it('should handle synchronous errors thrown by a tool', async () => {
    // Simulate a tool that throws before returning a Promise.
    validTool.execute.mockImplementation(() => {
      throw new Error('Unexpected synchronous failure');
    });

    await expect(
      service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
    ).rejects.toThrow('The requested support tool could not be executed.');
  });

  it('should handle tools without an execute function', async () => {
    // Simulate an incorrectly configured tool without an execute function.
    const invalidTool = {
      ...validTool,
      name: 'missing_execute_tool',
      execute: undefined,
    };

    mockToolRegistry.get.mockReturnValue(invalidTool as any);

    await expect(
      service.execute(invalidTool.name, JSON.stringify({ query: 'arabica' })),
    ).rejects.toThrow('The requested support tool could not be executed.');
  });

  it('should return the tool result when execution completes before timeout', async () => {
    // Simulate a tool that completes successfully before the timeout expires.
    const expectedResult = {
      success: true,
      count: 2,
    };

    validTool.execute.mockResolvedValue(expectedResult);

    await expect(
      service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
    ).resolves.toEqual(expectedResult);

    expect(validTool.execute).toHaveBeenCalledTimes(1);
  });

  it('should not expose BadRequestException thrown by a tool', async () => {
    // Simulate a tool throwing an internal BadRequestException.
    validTool.execute.mockRejectedValue(
      new BadRequestException('Internal validation details'),
    );

    await expect(
      service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
    ).rejects.toThrow('The requested support tool could not be executed.');
  });

  describe('additional validator caching cases', () => {
    it('should reuse cached validators after argument validation failures', async () => {
      // Compile the schema once, even when the first validation fails.
      const compileSpy = jest.spyOn((service as any).ajv, 'compile');

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 123 })),
      ).rejects.toThrow('The tool arguments are invalid.');

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).resolves.toBeDefined();

      expect(compileSpy).toHaveBeenCalledTimes(1);
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should not compile schemas for malformed JSON arguments', async () => {
      // Reject malformed JSON before schema compilation.
      const compileSpy = jest.spyOn((service as any).ajv, 'compile');

      await expect(
        service.execute(validTool.name, '{"query":'),
      ).rejects.toThrow('The tool arguments must be valid JSON.');

      expect(compileSpy).not.toHaveBeenCalled();
    });

    describe('additional tool execution cases', () => {
      it('should handle synchronous errors thrown by a tool', async () => {
        // Simulate an execution method throwing before returning a Promise.
        validTool.execute.mockImplementation(() => {
          throw new Error('Unexpected synchronous failure');
        });

        await expect(
          service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
        ).rejects.toThrow('The requested support tool could not be executed.');
      });

      it('should not expose BadRequestException thrown by a tool', async () => {
        // Internal tool errors must not leak through the executor.
        validTool.execute.mockRejectedValue(
          new BadRequestException('Internal validation details'),
        );

        await expect(
          service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
        ).rejects.toThrow('The requested support tool could not be executed.');
      });

      it('should handle tools without an execute function', async () => {
        // Simulate an incorrectly configured tool definition.
        const invalidTool = {
          ...validTool,
          name: 'missing_execute_tool',
          execute: undefined,
        };

        mockToolRegistry.get.mockReturnValue(invalidTool as any);

        await expect(
          service.execute(
            invalidTool.name,
            JSON.stringify({ query: 'arabica' }),
          ),
        ).rejects.toThrow('The requested support tool could not be executed.');
      });
    });
  });

  describe('output validation', () => {
    it('should reject outputs larger than 32 KB', async () => {
      // Simulate a tool returning a payload larger than the output limit.
      validTool.execute.mockResolvedValue({
        data: 'a'.repeat(33 * 1024),
      });

      await expect(
        service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('should not return oversized tool output to the caller', async () => {
      // Simulate a tool returning a payload larger than the output limit.
      const oversizedResult = {
        data: 'a'.repeat(33 * 1024),
      };

      validTool.execute.mockResolvedValue(oversizedResult);

      const execution = service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      await expect(execution).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );

      // Confirm the tool ran, but its oversized result was rejected.
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should reject outputs containing BigInt values', async () => {
      // Simulate a tool returning a value that cannot be serialized as JSON.
      validTool.execute.mockResolvedValue({
        data: BigInt(1),
      });

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).rejects.toThrow('The tool returned an invalid output.');
    });

    it('should reject multibyte UTF-8 outputs larger than 32 KB', async () => {
      // Create an output containing multibyte Persian characters.
      const expectedResult = {
        data: 'ق'.repeat(16_400),
      };

      const serializedResult = JSON.stringify(expectedResult);

      // Character count remains below 32 KB.
      expect(serializedResult.length).toBeLessThan(32 * 1024);

      // Actual UTF-8 byte size exceeds the configured output limit.
      expect(Buffer.byteLength(serializedResult, 'utf8')).toBeGreaterThan(
        32 * 1024,
      );

      validTool.execute.mockResolvedValue(expectedResult);

      await expect(
        service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(InternalServerErrorException);

      // Oversized output must be rejected after tool execution.
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should accept outputs exactly at the 32 KB size limit', async () => {
      // Create a serialized JSON result whose exact size is 32 KB.
      // The JSON wrapper {"data":""} occupies 11 ASCII bytes.
      const expectedResult = {
        data: 'a'.repeat(32 * 1024 - 11),
      };

      const serializedResult = JSON.stringify(expectedResult);

      expect(Buffer.byteLength(serializedResult, 'utf8')).toBe(32 * 1024);

      validTool.execute.mockResolvedValue(expectedResult);

      const result = await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      // Verify that a boundary-sized result is accepted without modification.
      expect(result).toEqual(expectedResult);
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should reject undefined outputs', async () => {
      // Undefined cannot be represented as a valid standalone JSON result.
      validTool.execute.mockResolvedValue(undefined);

      await expect(
        service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('should accept null outputs as valid JSON results', async () => {
      // Null is a valid JSON value and can be safely serialized.
      validTool.execute.mockResolvedValue(null);

      const result = await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      // Verify that null is returned without being rejected.
      expect(result).toBeNull();

      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should reject outputs that cannot be serialized as JSON', async () => {
      // Create a circular reference that JSON.stringify cannot serialize.
      const circularResult: Record<string, unknown> = {};
      circularResult.self = circularResult;

      validTool.execute.mockResolvedValue(circularResult);

      await expect(
        service.execute(
          'search_products',
          JSON.stringify({ query: 'arabica' }),
        ),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('should accept valid nested JSON outputs', async () => {
      // Simulate a realistic nested product response from a support tool.
      const expectedResult = {
        success: true,
        product: {
          title: 'قهوه عربیکا',
          pricing: {
            price: 350000,
            originalPrice: 400000,
          },
          inventory: {
            stock: 10,
            reservedStock: 2,
            availableStock: 8,
          },
        },
      };

      validTool.execute.mockResolvedValue(expectedResult);

      const result = await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      // Verify nested JSON output is returned without modification.
      expect(result).toEqual(expectedResult);
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should accept Persian UTF-8 outputs within the size limit', async () => {
      // Create a Persian response that remains below the UTF-8 byte limit.
      const expectedResult = {
        success: true,
        message: 'اطلاعات محصول با موفقیت دریافت شد.',
        product: {
          title: 'قهوه عربیکا',
          description: 'قهوه با عطر و طعم ملایم',
          availableStock: 8,
        },
      };

      const serializedResult = JSON.stringify(expectedResult);

      // Verify the serialized Persian response remains within 32 KB.
      expect(Buffer.byteLength(serializedResult, 'utf8')).toBeLessThanOrEqual(
        32 * 1024,
      );

      validTool.execute.mockResolvedValue(expectedResult);

      const result = await service.execute(
        'search_products',
        JSON.stringify({ query: 'arabica' }),
      );

      // Verify Persian content is returned without modification.
      expect(result).toEqual(expectedResult);
      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should reject outputs that cannot be serialized as JSON objects', async () => {
      // Simulate a tool returning a function instead of a valid JSON object.
      validTool.execute.mockResolvedValue(() => 'unexpected');

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).rejects.toThrow('The tool returned an unsupported output.');
    });

    it('should reject Symbol outputs as unsupported results', async () => {
      // Simulate a tool returning a Symbol value that JSON cannot serialize.
      validTool.execute.mockResolvedValue(Symbol('unsupported'));

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).rejects.toThrow('The tool returned an unsupported output.');
    });

    it('should accept valid array outputs', async () => {
      // Simulate a tool returning a valid list of products.
      const output = [
        {
          id: 'product-1',
          title: 'قهوه عربیکا',
          price: 250000,
        },
        {
          id: 'product-2',
          title: 'قهوه روبوستا',
          price: 180000,
        },
      ];

      validTool.execute.mockResolvedValue(output);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'coffee' })),
      ).resolves.toEqual(output);
    });

    it('should accept valid string outputs', async () => {
      // Simulate a tool returning a valid text response.
      const output = 'Product search completed successfully.';

      validTool.execute.mockResolvedValue(output);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'coffee' })),
      ).resolves.toBe(output);
    });

    it('should accept valid numeric outputs', async () => {
      // Simulate a tool returning a numeric result.
      const output = 250000;

      validTool.execute.mockResolvedValue(output);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'coffee' })),
      ).resolves.toBe(output);
    });

    it.each([true, false])(
      'should accept valid boolean output: %s',
      async (output) => {
        // Simulate a tool returning a boolean result.
        validTool.execute.mockResolvedValue(output);

        await expect(
          service.execute(validTool.name, JSON.stringify({ query: 'coffee' })),
        ).resolves.toBe(output);
      },
    );

    it('should handle errors thrown by toJSON during output serialization', async () => {
      // Simulate an output whose custom JSON serializer throws an error.
      const output = {
        toJSON: () => {
          throw new Error('Serialization failed');
        },
      };

      validTool.execute.mockResolvedValue(output);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).rejects.toThrow('The tool returned an invalid output.');
    });

    it('should not return oversized output to the caller', async () => {
      // Simulate a tool returning an output larger than the allowed limit.
      const oversizedOutput = {
        data: 'a'.repeat(40 * 1024),
      };

      validTool.execute.mockResolvedValue(oversizedOutput);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).rejects.toThrow('The tool output exceeded the allowed size.');

      expect(validTool.execute).toHaveBeenCalledTimes(1);
    });

    it('should accept outputs containing undefined object properties', async () => {
      // JSON.stringify omits object properties whose values are undefined.
      const output = {
        success: true,
        optionalData: undefined,
      };

      validTool.execute.mockResolvedValue(output);

      await expect(
        service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
      ).resolves.toEqual(output);
    });

    describe('additional JSON output cases', () => {
      it.each([
        ['empty object', {}],
        ['empty array', []],
        ['zero', 0],
        ['negative number', -100],
        ['empty string', ''],
        ['false', false],
      ])('should accept %s output', async (_description, output) => {
        // Verify valid JSON values are preserved without modification.
        validTool.execute.mockResolvedValue(output);

        await expect(
          service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
        ).resolves.toEqual(output);
      });

      it('should reject outputs containing BigInt values', async () => {
        // BigInt cannot be serialized by JSON.stringify.
        validTool.execute.mockResolvedValue({ value: BigInt(1) });

        await expect(
          service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
        ).rejects.toThrow('The tool returned an invalid output.');
      });

      it('should reject outputs containing circular references', async () => {
        // Circular references cannot be serialized as JSON.
        const output: Record<string, unknown> = {};
        output.self = output;

        validTool.execute.mockResolvedValue(output);

        await expect(
          service.execute(validTool.name, JSON.stringify({ query: 'arabica' })),
        ).rejects.toThrow('The tool returned an invalid output.');
      });
    });
  });
});
