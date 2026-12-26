import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { retryDatabaseRead } from "@/lib/retry-database-read.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await retryDatabaseRead(() => db.execute(sql`select 1`));
    return Response.json({ ok: true, db: "up" });
  } catch (err) {
    return Response.json(
      { ok: false, db: "down", error: err instanceof Error ? err.message : "unknown" },
      { status: 503 }
    );
  }
}
