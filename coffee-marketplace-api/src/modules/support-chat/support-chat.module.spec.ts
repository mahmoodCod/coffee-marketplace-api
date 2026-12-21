import { MODULE_METADATA } from '@nestjs/common/constants';

import { SupportChatModule } from './support-chat.module';
import { SupportChatController } from './controllers/support-chat.controller';
import { SupportChatService } from './services/support-chat.service';

import { ToolRegistryService } from './tools/services/tool-registry.service';
import { ToolExecutorService } from './tools/services/tool-executor.service';
import { SearchProductsTool } from './tools/search-products.tool';
import { SupportChatToolsBootstrap } from './tools/support-chat-tools.bootstrap';

describe('SupportChatModule', () => {
  // Read the providers registered in the NestJS module metadata.
  const providers: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.PROVIDERS, SupportChatModule) ?? [];

  // Read the controllers registered in the NestJS module metadata.
  const controllers: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, SupportChatModule) ?? [];

  // Read the exports declared by the module.
  const exports: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.EXPORTS, SupportChatModule) ?? [];

  describe('providers', () => {
    it('should register all support chat tool providers', () => {
      // Verify that every component of the tool system is registered.
      expect(providers).toEqual(
        expect.arrayContaining([
          ToolRegistryService,
          ToolExecutorService,
          SearchProductsTool,
          SupportChatToolsBootstrap,
        ]),
      );
    });

    it('should register the support chat service', () => {
      // Ensure the main service is available through NestJS dependency injection.
      expect(providers).toContain(SupportChatService);
    });

    it('should not register duplicate tool providers', () => {
      // Prevent accidental duplicate provider declarations.
      const toolProviders = [
        ToolRegistryService,
        ToolExecutorService,
        SearchProductsTool,
        SupportChatToolsBootstrap,
      ];

      for (const provider of toolProviders) {
        const occurrences = providers.filter(
          (registeredProvider) => registeredProvider === provider,
        );

        expect(occurrences).toHaveLength(1);
      }
    });
  });

  describe('controllers', () => {
    it('should register the support chat controller', () => {
      // Verify that the HTTP controller is part of the module.
      expect(controllers).toContain(SupportChatController);
    });
  });

  describe('exports', () => {
    it('should not expose internal tool providers as module exports', () => {
      // Tool infrastructure should remain encapsulated inside SupportChatModule.
      expect(exports).not.toContain(ToolRegistryService);
      expect(exports).not.toContain(ToolExecutorService);
      expect(exports).not.toContain(SearchProductsTool);
      expect(exports).not.toContain(SupportChatToolsBootstrap);
    });
  });
});
