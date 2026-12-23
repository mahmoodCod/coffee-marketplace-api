import { getMetadataArgsStorage } from 'typeorm';

import { GuestIdentityOrmEntity } from '../guest-identity.orm-entity';

describe('GuestIdentityOrmEntity', () => {
  const metadata = getMetadataArgsStorage();

  const tableMetadata = metadata.tables.find(
    (table) => table.target === GuestIdentityOrmEntity,
  );

  const columns = metadata.columns.filter(
    (column) => column.target === GuestIdentityOrmEntity,
  );

  const indices = metadata.indices.filter(
    (index) => index.target === GuestIdentityOrmEntity,
  );

  const getColumn = (propertyName: string) =>
    columns.find((column) => column.propertyName === propertyName);

  describe('entity metadata', () => {
    it('should define the correct database table name', () => {
      expect(tableMetadata).toBeDefined();
      expect(tableMetadata?.name).toBe('support_chat_guest_identities');
    });

    it('should define the guest identity identifier as a UUID primary column', () => {
      const primaryColumn = metadata.columns.find(
        (column) =>
          column.target === GuestIdentityOrmEntity &&
          column.propertyName === 'id' &&
          column.mode === 'regular',
      );

      expect(primaryColumn).toBeDefined();
      expect(primaryColumn?.options).toEqual(
        expect.objectContaining({
          type: 'uuid',
        }),
      );
    });
  });

  describe('token hash column', () => {
    it('should map the token hash to the correct database column', () => {
      const column = getColumn('tokenHash');

      expect(column).toBeDefined();
      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'token_hash',
          type: 'varchar',
          length: 64,
        }),
      );
    });

    it('should enforce uniqueness on the token hash column', () => {
      const column = getColumn('tokenHash');

      expect(column?.options.unique).toBe(true);
    });

    it('should not define a raw authentication token column', () => {
      const rawTokenColumn = columns.find(
        (column) =>
          column.propertyName === 'token' || column.propertyName === 'rawToken',
      );

      expect(rawTokenColumn).toBeUndefined();
    });
  });

  describe('timestamp columns', () => {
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

    it('should define the expiration timestamp correctly', () => {
      const column = getColumn('expiresAt');

      expect(column).toBeDefined();
      expect(column?.options).toEqual(
        expect.objectContaining({
          name: 'expires_at',
          type: 'timestamptz',
        }),
      );
    });
  });

  describe('database indices', () => {
    it('should define the expiration timestamp index', () => {
      const index = indices.find(
        (item) => item.name === 'IDX_support_chat_guest_identities_expires_at',
      );

      expect(index).toBeDefined();
      expect(index?.columns).toEqual(['expiresAt']);
    });

    it('should define exactly one database index', () => {
      expect(indices).toHaveLength(1);
    });
  });

  describe('column configuration', () => {
    it('should define exactly four database columns', () => {
      expect(columns).toHaveLength(4);
    });

    it('should use the expected database column types', () => {
      expect(getColumn('id')?.options.type).toBe('uuid');
      expect(getColumn('tokenHash')?.options.type).toBe('varchar');
      expect(getColumn('createdAt')?.options.type).toBe('timestamptz');
      expect(getColumn('expiresAt')?.options.type).toBe('timestamptz');
    });
  });
});
