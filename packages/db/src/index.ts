import type { Database, Json } from './database.types';

export type { Database, Json };

type PublicSchema = Database['public'];

/** Row type for a public table: `Row<'properties'>`. */
export type Row<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];
export type Insert<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Insert'];
export type Update<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Update'];
export type Enum<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];

export type MembershipRole = Enum<'membership_role'>;
