import { databaseConfigured } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ mode: databaseConfigured() ? "database" : "browser" });
}
