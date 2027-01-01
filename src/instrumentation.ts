export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.DATABASE_URL?.trim()) return;
  const { migrateDatabase } = await import("./server/migrate");
  await migrateDatabase();
}
