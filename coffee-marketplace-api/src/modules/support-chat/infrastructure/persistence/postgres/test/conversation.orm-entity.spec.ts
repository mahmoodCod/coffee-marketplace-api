import { getMetadataArgsStorage } from 'typeorm';

import { ConversationOrmEntity } from '../conversation.orm-entity';

describe('ConversationOrmEntity', () => {
  const metadata = getMetadataArgsStorage();

  const tableMetadata = metadata.tables.find(
    (table) => table.target === ConversationOrmEntity,
  );

  const columns = metadata.columns.filter(
    (column) => column.target === ConversationOrmEntity,
  );

  const indices = metadata.indices.filter(
    (index) => index.target === ConversationOrmEntity,
  );

  const getColumn = (propertyName: string) =>
    columns.find((column) => column.propertyName === propertyName);

  describe('entity metadata', () => {
    it('should define the correct database table name', () => {
      expect(tableMetadata).toBeDefined();
      expect(tableMetadata?.name).toBe('support_chat_conversations');
    });

    it('should define the conversation identifier as the primary column', () => {
      const column = getColumn('id');

      expect(column).toBeDefined();
      expect(column?.mode).toBe('regular');
      expect(column?.options).toEqual(
        expect.objectContaining({
          type: 'uuid',
        }),
      );

      const primaryColumn = metadata.columns.find(
        (item) =>
          item.target === ConversationOrmEntity &&
          item.propertyName === 'id' &&
          item.mode === 'regular',
      );

      expect(primaryColumn).toBeDefined();
    });
  });

  describe('ownership columns', () => {
    it('should define the owner type column correctly', () => {
      const column = getColumn('ownerType');

      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'owner_type',
          type: 'varchar',
          length: 10,
        }),
      );
    });

    it('should define the owner identifier as a UUID column', () => {
      const column = getColumn('ownerId');

      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'owner_id',
          type: 'uuid',
        }),
      );
    });
  });

  describe('lifecycle columns', () => {
    it('should define the conversation status with the active default value', () => {
      const column = getColumn('status');

      expect(column?.options).toEqual(
        expect.objectContaining({
          type: 'varchar',
          length: 10,
          default: 'active',
        }),
      );
    });

    it('should define the creation timestamp as a create date column', () => {
      const column = columns.find(
        (item) =>
          item.propertyName === 'createdAt' && item.mode === 'createDate',
      );

      expect(column).toBeDefined();
      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'created_at',
          type: 'timestamptz',
        }),
      );
    });

    it('should define the update timestamp as an update date column', () => {
      const column = columns.find(
        (item) =>
          item.propertyName === 'updatedAt' && item.mode === 'updateDate',
      );

      expect(column).toBeDefined();
      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'updated_at',
          type: 'timestamptz',
        }),
      );
    });

    it('should define the expiration timestamp correctly', () => {
      const column = getColumn('expiresAt');

      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'expires_at',
          type: 'timestamptz',
        }),
      );
    });
  });

  describe('database indices', () => {
    it('should define the owner lookup index', () => {
      const index = indices.find(
        (item) => item.name === 'IDX_support_chat_conversations_owner',
      );

      expect(index).toBeDefined();
      expect(index?.columns).toEqual(['ownerType', 'ownerId']);
    });

    it('should define the status and expiration index', () => {
      const index = indices.find(
        (item) =>
          item.name === 'IDX_support_chat_conversations_status_expiration',
      );

      expect(index).toBeDefined();
      expect(index?.columns).toEqual(['status', 'expiresAt']);
    });

    it('should define exactly two database indices', () => {
      expect(indices).toHaveLength(2);
    });
  });
});
