import { MODULE_METADATA } from '@nestjs/common/constants';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';

import { SupportChatModule } from './support-chat.module';
import { SupportChatController } from './controllers/support-chat.controller';
import { SupportChatService } from './services/support-chat.service';
import { SupportChatHistoryService } from './services/support-chat-history.service';

import { ProductModule } from '../products/products.module';
import { AuthModule } from '../auth/auth.module';

import { SUPPORT_CHAT_TOKENS } from './constants/support-chat.tokens';

import { ConversationHistoryUseCase } from './domain/application/use-cases/conversation-history.use-case';
import { ConversationLifecycleUseCase } from './domain/application/use-cases/conversation-lifecycle.use-case';
import { ConversationStateUseCase } from './domain/application/use-cases/conversation-state.use-case';
import { GuestIdentityUseCase } from './domain/application/use-cases/guest-identity.use-case';
import { ProductReferenceUseCase } from './domain/application/use-cases/product-reference.use-case';

import { ConversationOrmEntity } from './infrastructure/persistence/postgres/conversation.orm-entity';
import { GuestIdentityOrmEntity } from './infrastructure/persistence/postgres/guest-identity.orm-entity';

import { TypeOrmConversationRepository } from './infrastructure/persistence/postgres/typeorm-conversation.repository';
import { TypeOrmGuestIdentityRepository } from './infrastructure/persistence/postgres/typeorm-guest-identity.repository';

import { RedisConversationTurnRepository } from './infrastructure/persistence/redis/redis-conversation-turn.repository';
import { RedisConversationStateRepository } from './infrastructure/persistence/redis/redis-conversation-state.repository';
import { RedisProductReferenceRepository } from './infrastructure/persistence/redis/redis-product-reference.repository';

import { ToolRegistryService } from './tools/services/tool-registry.service';
import { ToolExecutorService } from './tools/services/tool-executor.service';
import { SearchProductsTool } from './tools/search-products.tool';
import { SupportChatToolsBootstrap } from './tools/support-chat-tools.bootstrap';

describe('SupportChatModule', () => {
  // Read the providers registered in the NestJS module metadata.
  const providers: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.PROVIDERS, SupportChatModule) ?? [];

  // Read the imported modules and dynamic module configurations.
  const imports: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.IMPORTS, SupportChatModule) ?? [];

  // Read the controllers registered in the NestJS module metadata.
  const controllers: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, SupportChatModule) ?? [];

  // Read the exports declared by the module.
  const exports: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.EXPORTS, SupportChatModule) ?? [];

  const getProviderBinding = (token: unknown) =>
    providers.find(
      (provider) =>
        typeof provider === 'object' &&
        provider !== null &&
        'provide' in provider &&
        provider.provide === token,
    );

  describe('module imports', () => {
    it('should import the ProductModule', () => {
      expect(imports).toContain(ProductModule);
    });

    it('should import the AuthModule', () => {
      expect(imports).toContain(AuthModule);
    });

    it('should register TypeORM feature module', () => {
      const typeOrmFeatureModule = imports.find(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          'module' in item &&
          item.module === TypeOrmModule,
      );

      expect(typeOrmFeatureModule).toBeDefined();
    });

    it('should register both PostgreSQL entities in the TypeORM feature module', () => {
      const typeOrmFeatureModule = imports.find(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          'module' in item &&
          item.module === TypeOrmModule,
      ) as { providers?: unknown[] } | undefined;

      expect(typeOrmFeatureModule).toBeDefined();

      const repositoryProviders = typeOrmFeatureModule?.providers ?? [];

      const registeredTokens = repositoryProviders
        .filter(
          (provider) =>
            typeof provider === 'object' &&
            provider !== null &&
            'provide' in provider,
        )
        .map((provider) => (provider as { provide: unknown }).provide);

      expect(registeredTokens).toEqual(
        expect.arrayContaining([
          getRepositoryToken(ConversationOrmEntity),
          getRepositoryToken(GuestIdentityOrmEntity),
        ]),
      );
    });
  });

  describe('providers', () => {
    it('should register the support chat services', () => {
      expect(providers).toEqual(
        expect.arrayContaining([SupportChatService, SupportChatHistoryService]),
      );
    });

    it('should register all support chat tool providers', () => {
      expect(providers).toEqual(
        expect.arrayContaining([
          ToolRegistryService,
          ToolExecutorService,
          SearchProductsTool,
          SupportChatToolsBootstrap,
        ]),
      );
    });

    it('should register all application use cases', () => {
      expect(providers).toEqual(
        expect.arrayContaining([
          ConversationHistoryUseCase,
          ConversationLifecycleUseCase,
          ConversationStateUseCase,
          GuestIdentityUseCase,
          ProductReferenceUseCase,
        ]),
      );
    });

    it('should not register duplicate tool providers', () => {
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

  describe('PostgreSQL repository bindings', () => {
    it('should bind the conversation repository token to its TypeORM implementation', () => {
      expect(
        getProviderBinding(SUPPORT_CHAT_TOKENS.CONVERSATION_REPOSITORY),
      ).toEqual(
        expect.objectContaining({
          provide: SUPPORT_CHAT_TOKENS.CONVERSATION_REPOSITORY,
          useClass: TypeOrmConversationRepository,
        }),
      );
    });

    it('should bind the guest identity repository token to its TypeORM implementation', () => {
      expect(
        getProviderBinding(SUPPORT_CHAT_TOKENS.GUEST_IDENTITY_REPOSITORY),
      ).toEqual(
        expect.objectContaining({
          provide: SUPPORT_CHAT_TOKENS.GUEST_IDENTITY_REPOSITORY,
          useClass: TypeOrmGuestIdentityRepository,
        }),
      );
    });
  });

  describe('Redis repository bindings', () => {
    it('should bind the conversation turn repository token correctly', () => {
      expect(
        getProviderBinding(SUPPORT_CHAT_TOKENS.CONVERSATION_TURN_REPOSITORY),
      ).toEqual(
        expect.objectContaining({
          provide: SUPPORT_CHAT_TOKENS.CONVERSATION_TURN_REPOSITORY,
          useClass: RedisConversationTurnRepository,
        }),
      );
    });

    it('should bind the conversation state repository token correctly', () => {
      expect(
        getProviderBinding(SUPPORT_CHAT_TOKENS.CONVERSATION_STATE_REPOSITORY),
      ).toEqual(
        expect.objectContaining({
          provide: SUPPORT_CHAT_TOKENS.CONVERSATION_STATE_REPOSITORY,
          useClass: RedisConversationStateRepository,
        }),
      );
    });

    it('should bind the product reference repository token correctly', () => {
      expect(
        getProviderBinding(SUPPORT_CHAT_TOKENS.PRODUCT_REFERENCE_REPOSITORY),
      ).toEqual(
        expect.objectContaining({
          provide: SUPPORT_CHAT_TOKENS.PRODUCT_REFERENCE_REPOSITORY,
          useClass: RedisProductReferenceRepository,
        }),
      );
    });
  });

  describe('controllers', () => {
    it('should register the support chat controller', () => {
      expect(controllers).toContain(SupportChatController);
    });
  });

  describe('exports', () => {
    it('should export all repository tokens', () => {
      expect(exports).toEqual(
        expect.arrayContaining([
          SUPPORT_CHAT_TOKENS.CONVERSATION_REPOSITORY,
          SUPPORT_CHAT_TOKENS.GUEST_IDENTITY_REPOSITORY,
          SUPPORT_CHAT_TOKENS.CONVERSATION_TURN_REPOSITORY,
          SUPPORT_CHAT_TOKENS.CONVERSATION_STATE_REPOSITORY,
          SUPPORT_CHAT_TOKENS.PRODUCT_REFERENCE_REPOSITORY,
        ]),
      );
    });

    it('should export all application use cases', () => {
      expect(exports).toEqual(
        expect.arrayContaining([
          ConversationHistoryUseCase,
          ConversationLifecycleUseCase,
          ConversationStateUseCase,
          GuestIdentityUseCase,
          ProductReferenceUseCase,
        ]),
      );
    });

    it('should not expose internal tool providers as module exports', () => {
      expect(exports).not.toContain(ToolRegistryService);
      expect(exports).not.toContain(ToolExecutorService);
      expect(exports).not.toContain(SearchProductsTool);
      expect(exports).not.toContain(SupportChatToolsBootstrap);
    });
  });
});
