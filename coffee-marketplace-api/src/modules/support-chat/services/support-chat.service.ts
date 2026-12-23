import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import OpenAI from 'openai';

import { Product } from 'src/modules/products/entities/product.entity';
import { ProductService } from 'src/modules/products/services/product.service';
import { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

import { ConversationOwner } from '../domain/models/conversation-owner.model';
import {
  ConversationMessage,
  ConversationTurn,
} from '../domain/models/conversation-message.model';

import { ConversationLifecycleUseCase } from '../domain/application/use-cases/conversation-lifecycle.use-case';
import { ConversationHistoryUseCase } from '../domain/application/use-cases/conversation-history.use-case';
import { ConversationStateUseCase } from '../domain/application/use-cases/conversation-state.use-case';
import { GuestIdentityUseCase } from '../domain/application/use-cases/guest-identity.use-case';
import { ProductReferenceUseCase } from '../domain/application/use-cases/product-reference.use-case';

import {
  SUPPORT_CHAT_HISTORY_TTL_SECONDS,
  SUPPORT_CHAT_GUEST_IDENTITY_TTL_SECONDS,
} from '../constants/support-chat-history.constants';
import { ConversationProductReference } from '../domain/models/product-reference.model';
import { ToolRegistryService } from '../tools/services/tool-registry.service';
import { ToolExecutorService } from '../tools/services/tool-executor.service';

/**
 * ------------------------------------------------------------------------
 * Support Chat Service
 * ------------------------------------------------------------------------
 *
 * Coordinates customer conversations and AI responses.
 *
 * Responsibilities:
 * - Resolve guest and authenticated conversation ownership.
 * - Create or retrieve conversations.
 * - Manage conversation history and state.
 * - Manage conversation-scoped product references.
 * - Retrieve authoritative product information from PostgreSQL.
 * - Generate responses using the local AI server.
 *
 * Security:
 * - Raw guest tokens are returned only to the HTTP layer.
 * - Product UUIDs are never exposed to the AI model.
 * - Conversation ownership is validated by the Use Cases.
 * ------------------------------------------------------------------------
 */
@Injectable()
export class SupportChatService {
  private readonly logger = new Logger(SupportChatService.name);

  private readonly ai: OpenAI;

  constructor(
    private readonly productService: ProductService,
    private readonly conversationLifecycle: ConversationLifecycleUseCase,
    private readonly conversationHistory: ConversationHistoryUseCase,
    private readonly conversationState: ConversationStateUseCase,
    private readonly guestIdentity: GuestIdentityUseCase,
    private readonly productReferences: ProductReferenceUseCase,
    private readonly toolRegistry: ToolRegistryService,
    private readonly toolExecutor: ToolExecutorService,
  ) {
    // Connect to the local OpenAI-compatible LM Studio server.
    this.ai = new OpenAI({
      apiKey: 'lm-studio',
      baseURL: 'http://127.0.0.1:5001/v1',
    });
  }

  /**
   * Normalizes Persian and Arabic characters before intent detection.
   */
  private normalizeCustomerMessage(message: string): string {
    return message
      .trim()
      .toLowerCase()
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[\u200c\u200f]/g, ' ')
      .replace(/[؟?!،,.؛:()[\]{}"«»]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Detects general product catalog requests.
   */
  private isCatalogQuestion(message: string): boolean {
    const normalized = this.normalizeCustomerMessage(message);

    // Detect common Persian catalog questions directly.
    const catalogPatterns = [
      /چه\s+محصولی/,
      /چه\s+محصولاتی/,
      /چه\s+قهوه/,
      /چه\s+کالا/,
      /چه\s+اجناسی/,
      /چه\s+چیزی\s+دارید/,
      /چی\s+دارید/,
      /چی\s+دارین/,
      /چیا\s+دارید/,
      /چیا\s+دارین/,
      /محصولات\s+(شما|فروشگاه|فروشگاهت)/,
      /محصولی\s+در\s+(فروشگاه|فروشگاهت)/,
      /لیست\s+(خودت|محصولات|قهوه|کالا)/,
      /فهرست\s+(محصولات|قهوه|کالا)/,
      /همه\s+محصولات/,
      /تمام\s+محصولات/,
      /محصولات\s+موجود/,
      /توی\s+فروشگاه\s+من\s+چی(?:ه|ست)/,
      /در\s+فروشگاه\s+من\s+چی(?:ه|ست)/,
      /(?:توی|در)\s+فروشگاه\s+.*\s+چی(?:ه|ست)/,
    ];

    if (catalogPatterns.some((pattern) => pattern.test(normalized))) {
      return true;
    }

    // Specific product names should not be classified as general catalog requests.
    const specificProductPatterns = [
      /عربیکا/,
      /روبوستا/,
      /ترک/,
      /اتیوپی/,
      /کلمبیا/,
      /برزیل/,
      /کنیا/,
      /گواتمالا/,
      /موکاپات/,
      /اسپرسو/,
    ];

    if (specificProductPatterns.some((pattern) => pattern.test(normalized))) {
      return false;
    }

    const tokens = normalized.split(' ').filter(Boolean);

    const catalogWords = new Set([
      'محصول',
      'محصولات',
      'محصولی',
      'کالا',
      'کالاها',
      'فروشگاه',
      'قهوه',
      'قهوه‌ها',
      'تجهیزات',
      'اجناس',
      'فهرست',
      'لیست',
    ]);

    const questionWords = new Set([
      'چی',
      'چیا',
      'چه',
      'کدام',
      'کدوم',
      'همه',
      'تمام',
      'تمامی',
      'دارید',
      'دارین',
      'داری',
      'داره',
      'دارند',
      'دارن',
      'موجود',
      'موجوده',
      'نشون',
      'نشان',
      'نمایش',
      'معرفی',
    ]);

    const hasCatalogWord = tokens.some((token) => catalogWords.has(token));

    const hasQuestionWord = tokens.some((token) => questionWords.has(token));

    return hasCatalogWord && hasQuestionWord;
  }

  /**
   * Detects customer requests to search for or retrieve information
   * about specific marketplace products.
   */
  private isProductSearchQuestion(message: string): boolean {
    const normalized = this.normalizeCustomerMessage(message);

    // Identify messages that explicitly mention marketplace products.
    const productPatterns = [
      /قهوه/,
      /محصول/,
      /کالا/,
      /دانه/,
      /اسپرسو/,
      /روبوستا/,
      /عربیکا/,
      /آسیاب/,
      /فرنچ/,
      /موکاپات/,
      /قهوه\s*ساز/,
      /دم\s*افزار/,
    ];

    const hasProductKeyword = productPatterns.some((pattern) =>
      pattern.test(normalized),
    );

    if (!hasProductKeyword) {
      return false;
    }

    // Detect explicit search, discovery, and availability requests.
    const searchPatterns = [
      /جستجو/,
      /جست\s*و\s*جو/,
      /سرچ/,
      /پیدا\s*کن/,
      /پیداش\s*کن/,
      /نمایش\s*بده/,
      /نشون\s*بده/,
      /نشان\s*بده/,
      /معرفی\s*کن/,
      /معرفی\s*کنید/,
      /دنبال\s+.*(?:میگردم|می\s*گردم)/,
      /(?:میخوام|می\s*خواهم).*?(?:بخرم|تهیه\s*کنم)/,

      // Recognize product availability questions.
      /(?:دارید|دارین|موجوده|موجود\s+است|پیدا\s+میشه)/,
    ];

    if (searchPatterns.some((pattern) => pattern.test(normalized))) {
      return true;
    }

    // Detect requests for specific product information.
    const informationPatterns = [
      /اطلاعات/,
      /مشخصات/,
      /ویژگی/,
      /جزئیات/,
      /قیمت/,
      /موجودی/,
      /ترکیبات/,
      /طعم/,
      /وزن/,
      /کشور/,
    ];

    return informationPatterns.some((pattern) => pattern.test(normalized));
  }
  /**
   * Detects questions referring to a previously discussed product.
   */
  private isProductFollowUpQuestion(message: string): boolean {
    const normalized = this.normalizeCustomerMessage(message);

    const patterns = [
      // Price questions.
      /قیمتش/,
      /قیمت\s+(این|اون|همون)/,

      // Inventory and availability questions.
      /موجودی/,
      /^(?:موجوده|موجود\s+هست)$/,
      /ناموجود/,
      /موجود\s+هست/,
      /چقدر\s+موجود/,
      /چه\s+مقدار\s+موجود/,
      /چند\s+تا\s+موجود/,
      /چند\s+عدد\s+موجود/,
      /ازش\s+چقدر/,
      /ازش\s+چند/,

      // Short follow-up questions.
      /^(چنده|چقدره|موجوده|موجود\s+هست)$/,

      // Product references.
      /^(این|اون|همون)(\s+(محصول|قهوه|کالا))?(\s+(چنده|چقدره|موجوده|موجود\s+هست))?$/,

      // Product detail questions.
      /مشخصاتش/,
      /ویژگی\s*هاش/,
      /ترکیباتش/,
      /طعمش/,
      /وزنش/,
      /کشورش/,
      /درباره\s+(این|اون|همون)/,
      /رزرو/,
      /رزرو\s+شده/,
      /چند\s+تا\s+رزرو/,
      /تعداد\s+رزرو/,
      /رزرو/,
      /رزرو\s+شده/,
      /چند\s+تا\s+رزرو/,
      /تعداد\s+رزرو/,
      /باقی\s*مونده/,
      /باقی\s*مانده/,
      /چند\s+عدد/,
      /چند\s+تا/,
      /ازش\s+(چند|چه)/,
    ];

    return patterns.some((pattern) => pattern.test(normalized));
  }
  /**
   * Resolves ordinal product selections.
   *
   * Supports direct selections and natural Persian expressions.
   * The returned index is zero-based.
   */
  private getProductSelectionIndex(message: string): number | null {
    const normalized = this.normalizeCustomerMessage(message);

    const ordinalMap = new Map<string, number>([
      ['اول', 0],
      ['اولی', 0],
      ['اولین', 0],
      ['یکم', 0],
      ['1', 0],
      ['۱', 0],

      ['دوم', 1],
      ['دومی', 1],
      ['دومین', 1],
      ['2', 1],
      ['۲', 1],

      ['سوم', 2],
      ['سومی', 2],
      ['سومین', 2],
      ['3', 2],
      ['۳', 2],

      ['چهارم', 3],
      ['چهارمی', 3],
      ['چهارمین', 3],
      ['4', 3],
      ['۴', 3],

      ['پنجم', 4],
      ['پنجمی', 4],
      ['پنجمین', 4],
      ['5', 4],
      ['۵', 4],
    ]);

    const selectionWords = new Set(['مورد', 'محصول', 'گزینه']);

    // Handle direct ordinal selections.
    const tokens = normalized.split(/\s+/).filter(Boolean);

    if (tokens.length === 1) {
      return ordinalMap.get(tokens[0]) ?? null;
    }

    // Handle expressions such as "محصول دوم" and "گزینه سوم".
    if (tokens.length >= 2 && selectionWords.has(tokens[0])) {
      const index = ordinalMap.get(tokens[1]);

      if (index !== undefined) {
        return index;
      }
    }

    // Handle expressions such as "دومی رو می‌خوام".
    for (let i = 0; i < tokens.length; i++) {
      const index = ordinalMap.get(tokens[i]);

      if (index === undefined) {
        continue;
      }

      const previousToken = tokens[i - 1];
      const nextToken = tokens[i + 1];

      const hasSelectionContext =
        selectionWords.has(previousToken) ||
        selectionWords.has(nextToken) ||
        ['رو', 'را', 'میخوام', 'میخواهم', 'انتخاب', 'می‌خوام'].includes(
          nextToken,
        );

      if (hasSelectionContext) {
        return index;
      }
    }

    return null;
  }
  /**
   * Returns product references in their original display order.
   */
  private async getOrderedProductReferences(
    conversationId: string,
    owner: ConversationOwner,
  ): Promise<ConversationProductReference[]> {
    return this.productReferences.getAll(conversationId, owner);
  }
  /**
   * Resolves the requester and creates or retrieves their conversation.
   */
  private async resolveConversation(
    conversationId: string | undefined,
    user: JwtPayload | null,
    rawGuestToken?: string,
  ) {
    let owner: ConversationOwner;
    let guestToken: string | undefined;

    if (user) {
      owner = {
        type: 'user',
        id: user.sub,
      };
    } else {
      const guest = await this.guestIdentity.resolve(
        rawGuestToken,
        SUPPORT_CHAT_GUEST_IDENTITY_TTL_SECONDS,
      );

      owner = {
        type: 'guest',
        id: guest.guestIdentity.id,
      };

      guestToken = guest.rawToken;
    }

    // Existing conversations must belong to the resolved requester.
    const conversation = conversationId
      ? await this.conversationLifecycle.get(conversationId, owner)
      : await this.conversationLifecycle.create(
          owner,
          SUPPORT_CHAT_HISTORY_TTL_SECONDS,
        );

    // Refresh the conversation expiration after a valid customer request.
    await this.conversationLifecycle.refreshExpiration(
      conversation.id,
      owner,
      SUPPORT_CHAT_HISTORY_TTL_SECONDS,
    );

    return {
      conversationId: conversation.id,
      owner,
      guestToken,
    };
  }

  /**
   * Persists a completed user/assistant turn.
   */
  private async persistTurn(
    conversationId: string,
    owner: ConversationOwner,
    message: string,
    reply: string,
    previousTurns: ConversationTurn[],
  ): Promise<void> {
    const now = new Date();

    const userMessage: ConversationMessage = {
      id: randomUUID(),
      conversationId,
      role: 'user',
      content: message,
      createdAt: now,
    };

    const assistantMessage: ConversationMessage = {
      id: randomUUID(),
      conversationId,
      role: 'assistant',
      content: reply,
      createdAt: now,
    };

    const lastTurn = previousTurns.reduce<ConversationTurn | null>(
      (latest, current) =>
        !latest || current.sequence > latest.sequence ? current : latest,
      null,
    );

    const turn: ConversationTurn = {
      requestId: randomUUID(),
      sequence: lastTurn ? lastTurn.sequence + 1 : 1,
      messages: [userMessage, assistantMessage],
      createdAt: now,
    };

    await this.conversationHistory.appendTurn(conversationId, owner, turn);
  }

  /**
   * Creates a short response and persists it as a conversation turn.
   */
  private async returnShortReply(
    conversationId: string,
    owner: ConversationOwner,
    message: string,
    reply: string,
    history: ConversationTurn[],
    guestToken?: string,
  ) {
    await this.persistTurn(conversationId, owner, message, reply, history);

    return {
      reply,
      conversationId,
      ...(guestToken ? { guestToken } : {}),
    };
  }

  /**
   * Loads products in the exact order of their conversation references.
   */
  private async loadReferencedProducts(
    conversationId: string,
    owner: ConversationOwner,
  ): Promise<Product[]> {
    const references = await this.getOrderedProductReferences(
      conversationId,
      owner,
    );

    if (references.length === 0) {
      return [];
    }

    const products = await this.productService.findProductsByIdsForSupportChat(
      references.map((item) => item.productId),
    );

    const productMap = new Map(
      products.map((product) => [product.id, product]),
    );

    return references
      .map((reference) => productMap.get(reference.productId))
      .filter((product): product is Product => product !== undefined);
  }

  /**
   * Replaces all product references while preserving product display order.
   */
  private async replaceProductReferences(
    conversationId: string,
    owner: ConversationOwner,
    products: Product[],
    source: 'catalog_search' | 'product_details',
  ): Promise<void> {
    await this.productReferences.replaceAll(
      conversationId,
      owner,
      products.map((product, position) => ({
        productId: product.id,
        source,
        position,
      })),
    );
  }

  /**
   * Executes product search through the registered support tool.
   *
   * Internal product IDs are used only to create conversation references.
   */
  private async searchProductsUsingTool(query: string): Promise<Product[]> {
    const result = (await this.toolExecutor.execute(
      'search_products',
      JSON.stringify({ query }),
    )) as {
      success?: boolean;
      productIds?: unknown;
    };

    if (
      !result.success ||
      !Array.isArray(result.productIds) ||
      result.productIds.length === 0
    ) {
      return [];
    }

    const productIds = result.productIds.filter(
      (id): id is string => typeof id === 'string',
    );

    if (productIds.length === 0) {
      return [];
    }

    // Load authoritative product entities without exposing their IDs to the AI.
    const loadedProducts =
      await this.productService.findProductsByIdsForSupportChat(productIds);

    const productMap = new Map(
      loadedProducts.map((product) => [product.id, product]),
    );

    // Preserve the exact order returned by the search tool.
    return productIds
      .map((productId) => productMap.get(productId))
      .filter((product): product is Product => product !== undefined);
  }

  /**
   * Removes internal product identifiers from tool results before sending
   * them to the AI model.
   *
   * Product IDs are backend-only identifiers and must never be exposed
   * through AI tool messages.
   */
  private toModelSafeToolResult(result: unknown): unknown {
    if (
      result === null ||
      typeof result !== 'object' ||
      Array.isArray(result)
    ) {
      return result;
    }

    const sanitizedResult = Object.fromEntries(
      Object.entries(result).filter(([key]) => key !== 'productIds'),
    );

    if (Array.isArray(sanitizedResult.products)) {
      sanitizedResult.products = sanitizedResult.products.map(
        (product: unknown) => {
          if (
            product === null ||
            typeof product !== 'object' ||
            Array.isArray(product)
          ) {
            return product;
          }

          // Remove the internal database ID from each product.
          const { id: _internalId, ...customerSafeProduct } = product as Record<
            string,
            unknown
          >;

          return customerSafeProduct;
        },
      );
    }

    return sanitizedResult;
  }
  /**
   * Processes a customer message and generates an AI response.
   */
  async sendMessage(
    message: string,
    conversationId?: string,
    user?: JwtPayload | null,
    rawGuestToken?: string,
  ): Promise<{
    reply: string;
    conversationId: string;
    guestToken?: string;
  }> {
    this.logger.log('Support chat request received');

    try {
      const resolved = await this.resolveConversation(
        conversationId,
        user ?? null,
        rawGuestToken,
      );

      const {
        conversationId: activeConversationId,
        owner,
        guestToken,
      } = resolved;

      const history = await this.conversationHistory.getHistory(
        activeConversationId,
        owner,
      );

      const previousMessages = history.flatMap((turn) => turn.messages);

      const catalogQuestion = this.isCatalogQuestion(message);

      // Catalog questions must never be treated as product follow-up questions.
      const followUpQuestion =
        !catalogQuestion && this.isProductFollowUpQuestion(message);

      const productSearchQuestion =
        !catalogQuestion &&
        !followUpQuestion &&
        this.isProductSearchQuestion(message);

      const selectionIndex = this.getProductSelectionIndex(message);

      this.logger.debug(
        JSON.stringify({
          message,
          catalogQuestion,
          followUpQuestion,
          productSearchQuestion,
          selectionIndex,
        }),
      );

      let products: Product[] = [];

      const state = await this.conversationState.get(
        activeConversationId,
        owner,
      );

      this.logger.debug(
        JSON.stringify({
          activeProductReference: state?.activeProductReference ?? null,
        }),
      );

      /**
       * Resolve an ordinal selection from conversation-scoped references.
       */
      if (selectionIndex !== null) {
        const references = await this.getOrderedProductReferences(
          activeConversationId,
          owner,
        );

        const selectedReference = references[selectionIndex];

        if (!selectedReference) {
          return this.returnShortReply(
            activeConversationId,
            owner,
            message,
            'این شماره در فهرست محصولات قبلی وجود ندارد. لطفاً یکی از محصولات نمایش‌داده‌شده را انتخاب کنید.',
            history,
            guestToken,
          );
        }

        // Resolve the selected product using its existing reference.
        products = await this.productService.findProductsByIdsForSupportChat([
          selectedReference.productId,
        ]);

        const selectedProduct = products[0];

        if (!selectedProduct) {
          return this.returnShortReply(
            activeConversationId,
            owner,
            message,
            'محصول انتخاب‌شده دیگر در فهرست محصولات فعال فروشگاه قرار ندارد. لطفاً محصول دیگری را انتخاب کنید.',
            history,
            guestToken,
          );
        }

        // Reuse the existing reference instead of creating a duplicate.
        await this.conversationState.update(activeConversationId, owner, {
          conversationId: activeConversationId,
          activeProductReference: selectedReference.reference,
          updatedAt: new Date(),
        });
      } else if (followUpQuestion) {
        if (state?.activeProductReference) {
          const reference = await this.productReferences.getByReference(
            activeConversationId,
            owner,
            state.activeProductReference,
          );

          products = await this.productService.findProductsByIdsForSupportChat([
            reference.productId,
          ]);

          if (products.length === 0) {
            await this.conversationState.update(activeConversationId, owner, {
              conversationId: activeConversationId,
              activeProductReference: null,
              updatedAt: new Date(),
            });

            return this.returnShortReply(
              activeConversationId,
              owner,
              message,
              'محصول انتخاب‌شده دیگر در فهرست محصولات فعال فروشگاه قرار ندارد. لطفاً محصول دیگری را انتخاب کنید.',
              history,
              guestToken,
            );
          }
        } else {
          products = await this.loadReferencedProducts(
            activeConversationId,
            owner,
          );

          this.logger.debug(`Follow-up products retrieved: ${products.length}`);

          if (products.length === 0) {
            return this.returnShortReply(
              activeConversationId,
              owner,
              message,
              'برای پاسخ دقیق‌تر، لطفاً نام محصول موردنظرتان را مشخص کنید.',
              history,
              guestToken,
            );
          }

          if (products.length > 1) {
            const productTitles = products
              .map((product, index) => `${index + 1}. ${product.title}`)
              .join('\n');

            return this.returnShortReply(
              activeConversationId,
              owner,
              message,
              `منظورتان کدام محصول است؟ لطفاً یکی از محصولات زیر را انتخاب کنید:\n${productTitles}`,
              history,
              guestToken,
            );
          }

          // Reuse the existing reference for the only matching product.
          const references = await this.getOrderedProductReferences(
            activeConversationId,
            owner,
          );

          const selectedReference = references.find(
            (reference) => reference.productId === products[0].id,
          );

          if (!selectedReference) {
            throw new Error(
              'The product reference for the selected product was not found.',
            );
          }

          await this.conversationState.update(activeConversationId, owner, {
            conversationId: activeConversationId,
            activeProductReference: selectedReference.reference,
            updatedAt: new Date(),
          });
        }
      } else if (catalogQuestion) {
        // Include all active products, including products with zero stock.
        products = await this.productService.findAllForSupportChat();

        await this.replaceProductReferences(
          activeConversationId,
          owner,
          products,
          'catalog_search',
        );

        await this.conversationState.update(activeConversationId, owner, {
          conversationId: activeConversationId,
          activeProductReference: null,
          updatedAt: new Date(),
        });

        if (products.length === 0) {
          return this.returnShortReply(
            activeConversationId,
            owner,
            message,
            'در حال حاضر هنوز محصولی در فروشگاه ثبت نشده است. به‌محض اضافه شدن محصولات، می‌توانید آن‌ها را در اینجا مشاهده کنید. اگر درباره انواع قهوه، تفاوت دانه‌ها یا روش‌های دم‌آوری سؤالی دارید، خوشحال می‌شوم راهنمایی‌تان کنم.',
            history,
            guestToken,
          );
        }
      } else if (productSearchQuestion) {
        // Execute the product search tool only for product-related requests.
        products = await this.searchProductsUsingTool(message);

        if (products.length > 0) {
          await this.replaceProductReferences(
            activeConversationId,
            owner,
            products,
            'catalog_search',
          );

          await this.conversationState.update(activeConversationId, owner, {
            conversationId: activeConversationId,
            activeProductReference: null,
            updatedAt: new Date(),
          });
        }
      } else {
        // General conversations should not trigger unnecessary product searches.
        products = [];
      }

      this.logger.log(`Retrieved products count: ${products.length}`);

      // Track whether the current message actually triggered a product search.
      const productSearchWasPerformed =
        catalogQuestion || productSearchQuestion;

      const productContext =
        products.length > 0
          ? JSON.stringify(
              products.map((product) => {
                const inventory = product.inventory;
                const availableStock = inventory
                  ? Math.max(inventory.stock - inventory.reservedStock, 0)
                  : null;

                return {
                  title: product.title,
                  description: product.description,
                  price: Number(product.price),
                  originalPrice: product.originalPrice
                    ? Number(product.originalPrice)
                    : null,
                  productType: product.productType,
                  weight: product.weight,
                  caffeineLevel: product.caffeineLevel,
                  flavorNotes: product.flavorNotes,
                  originCountry: product.originCountry,
                  ingredients: product.ingredients,
                  benefits: product.benefits,
                  howToUse: product.howToUse,
                  stock: inventory?.stock ?? null,
                  reservedStock: inventory?.reservedStock ?? null,
                  availableStock,
                  availability:
                    availableStock === null
                      ? 'وضعیت موجودی نامشخص است'
                      : availableStock > 0
                        ? 'موجود'
                        : 'ناموجود',
                };
              }),
              null,
              2,
            )
          : productSearchWasPerformed
            ? 'A product search was performed, but no matching products were found.'
            : 'No product search was performed for this message. Answer general questions without making assumptions about catalog availability.';

      /**
       * Build the conversation messages using persisted history.
       */
      const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        {
          role: 'system',
          content: [
            // Role and language
            'You are a professional customer support assistant for a coffee marketplace.',
            'Respond in natural, fluent, grammatically correct Persian when the customer writes in Persian.',
            'Use a polite, friendly, and professional tone.',

            // Product data accuracy
            'Use only the provided product information and tool results for product-related answers.',
            'Never invent product names, prices, discounts, inventory quantities, or product specifications.',
            'Always use the exact product title provided by the database or tools.',
            'Never claim that the catalog is empty when product information is provided.',
            'List every provided product when answering catalog questions.',
            'A product with zero available stock still exists in the catalog.',
            'Available stock equals stock minus reserved stock.',
            'Never describe a product as available when its available stock is zero.',
            'If inventory information is missing, say that availability is unknown.',
            'Do not reveal reserved stock or internal inventory calculations unless explicitly requested.',
            'If product details are missing, clearly state that the information is unavailable.',
            'Never use general knowledge as verified information about a specific product.',

            // Tool usage
            'Use the search_products tool when you need to search for products or retrieve product details.',
            'Do not invent product information when a tool can retrieve it.',
            'After receiving tool results, answer the customer using those results.',
            'If a tool returns no matching products, clearly explain that no matching products were found.',

            // Handle tool execution failures safely.
            'If a tool result contains success: false, treat the requested operation as unsuccessful.',
            'Never invent or guess information when a tool execution fails.',
            'If a tool fails, politely inform the customer that the information is temporarily unavailable. Do not repeatedly call the same failed tool without a valid reason.',

            // Conversation understanding
            'Use conversation history to understand follow-up questions.',
            'For follow-up questions, use retrieved product information rather than relying on previous AI responses.',
            'Never reveal internal references, UUIDs, or technical identifiers.',
            'Never display internal product references or product identifiers to customers.',
            'Never describe internal product references as product codes, order codes, or purchase links.',

            // Response quality
            'Keep answers concise, clear, and directly relevant to the customer question.',
            'Avoid repeating the same information in multiple sentences or paragraphs.',
            'When multiple details are requested, organize them using bullet lists.',
            'Use clean and readable standard Markdown formatting.',
            'Use proper paragraphs and actual line breaks.',
            'Never output literal escaped newline sequences such as \\n or \\r.',
            'Keep Persian words intact and never split words unnaturally.',
            'Use Persian digits when responding in Persian.',
            'Never mention internal technical terms such as database, catalog implementation, or inventory records.',
            'When information is unavailable, mention it once without unnecessary repetition.',
            'When no product search was performed, never claim that the product catalog is empty or that no matching products exist.',
          ].join(' '),
        },
        ...previousMessages
          .filter((item) => item.role === 'user' || item.role === 'assistant')
          .map((item) => ({
            role: item.role,
            content: item.content,
          })),
        {
          role: 'user',
          content: [
            `Customer question:\n${message}`,
            `Available product information:\n${productContext}`,
            'Please answer the customer naturally and accurately.',
          ].join('\n\n'),
        },
      ];

      const MAX_TOOL_ROUNDS = 3;
      const MAX_TOOL_CALLS_PER_REQUEST = 5;

      let totalToolCalls = 0;
      let rawReply: string | null = null;

      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const canCallTools = round < MAX_TOOL_ROUNDS;

        const response = await this.ai.chat.completions.create(
          {
            model: 'qwen3-4b-instruct-2507',
            messages,
            ...(canCallTools
              ? {
                  tools: this.toolRegistry.getDefinitions(),
                  tool_choice: 'auto' as const,
                }
              : {}),
          },
          {
            timeout: 120_000,
            maxRetries: 0,
          },
        );

        const assistantMessage = response.choices[0]?.message;

        this.logger.debug(
          JSON.stringify({
            round,
            toolCallsRequested: assistantMessage?.tool_calls?.length ?? 0,
            totalToolCalls,
            finishReason: response.choices[0]?.finish_reason,
            responseContent: assistantMessage?.content,
          }),
        );

        if (!assistantMessage) {
          throw new ServiceUnavailableException(
            'The AI service returned an empty response.',
          );
        }

        const toolCalls = assistantMessage.tool_calls ?? [];

        // Accept the response when the AI has finished generating text.
        if (toolCalls.length === 0) {
          rawReply = assistantMessage.content;
          break;
        }

        // The final round must not execute additional tool calls.
        if (!canCallTools) {
          this.logger.warn(
            'The AI requested additional tools after reaching the maximum tool rounds.',
          );
          break;
        }

        // Preserve the assistant tool-call message in the conversation.
        messages.push(assistantMessage);

        for (const toolCall of toolCalls) {
          if (toolCall.type !== 'function') {
            continue;
          }

          let toolResult: string;

          if (totalToolCalls >= MAX_TOOL_CALLS_PER_REQUEST) {
            this.logger.warn(
              `Tool execution limit reached. Tool "${toolCall.function.name}" was rejected.`,
            );

            toolResult = JSON.stringify({
              success: false,
              message:
                'The maximum number of tool executions has been reached.',
            });
          } else {
            totalToolCalls++;

            try {
              const result = await this.toolExecutor.execute(
                toolCall.function.name,
                toolCall.function.arguments,
              );

              // Never expose internal product IDs to the AI model.
              toolResult = JSON.stringify(this.toModelSafeToolResult(result));
            } catch (error: unknown) {
              const errorMessage =
                error instanceof Error
                  ? error.message
                  : 'Tool execution failed.';

              this.logger.warn(
                `Tool "${toolCall.function.name}" failed: ${errorMessage}`,
              );

              toolResult = JSON.stringify({
                success: false,
                message: 'The requested operation could not be completed.',
              });
            }
          }

          // Every function tool call must receive a matching tool response.
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: toolResult,
          });
        }
      }

      // Request one final text-only response if the tool loop did not produce one.
      if (rawReply === null) {
        this.logger.warn(
          'Requesting a final text-only response after tool calling was exhausted.',
        );

        const finalResponse = await this.ai.chat.completions.create(
          {
            model: 'qwen3-4b-instruct-2507',
            messages: [
              ...messages,
              {
                role: 'system',
                content:
                  'Do not call any tools. Provide the best possible customer-facing response using only the information already available. If the requested information is unavailable, explain that politely. Never invent facts.',
              },
            ],
          },
          {
            timeout: 120_000,
            maxRetries: 0,
          },
        );

        rawReply = finalResponse.choices[0]?.message?.content ?? null;
      }

      // Convert English digits to Persian digits in customer-facing responses.
      const persianDigits = '۰۱۲۳۴۵۶۷۸۹';

      const reply = rawReply
        ?.trim()
        .replace(/[0-9]/g, (digit) => persianDigits[Number(digit)]);

      if (reply === null) {
        throw new ServiceUnavailableException(
          'The AI service returned an empty response.',
        );
      }

      await this.persistTurn(
        activeConversationId,
        owner,
        message,
        reply,
        history,
      );

      return {
        reply,
        conversationId: activeConversationId,
        ...(guestToken ? { guestToken } : {}),
      };
    } catch (error: unknown) {
      // Preserve intentional HTTP errors and their original status codes.
      if (error instanceof HttpException) {
        throw error;
      }

      const errorMessage =
        error instanceof Error ? error.message : String(error);

      const errorStack = error instanceof Error ? error.stack : undefined;

      this.logger.error(
        `Support chat request failed: ${errorMessage}`,
        errorStack,
      );

      throw new ServiceUnavailableException(
        'The support chatbot is temporarily unavailable. Please try again later.',
      );
    }
  }
}
