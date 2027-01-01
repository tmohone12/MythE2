import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const cache = globalThis as unknown as { dbPool?: pg.Pool };

export function databaseConfigured(): boolean {
  return databaseUrl !== "";
}

export function getPool(): pg.Pool {
  if (databaseUrl === "") {
    throw new Error("No database is configured.");
  }
  cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
  return cache.dbPool;
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await getPool().query(text, params)).rows as T[];
}
