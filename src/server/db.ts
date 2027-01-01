import pg from "pg";

const cache = globalThis as unknown as { dbPool?: pg.Pool; dbUrl?: string };

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function databaseConfigured(): boolean {
  return databaseUrl() !== "";
}

export function getPool(): pg.Pool {
  const url = databaseUrl();
  if (url === "") {
    throw new Error("No database is configured.");
  }
  if (!cache.dbPool || cache.dbUrl !== url) {
    cache.dbPool = new pg.Pool({ connectionString: url, max: 5 });
    cache.dbUrl = url;
  }
  return cache.dbPool;
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await getPool().query(text, params)).rows as T[];
}
