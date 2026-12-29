/**
 * Comprobación de vida de la base configurada (DB_ENGINE), para
 * `GET /api/v1/health` (S5: 200 solo si la base contesta).
 *
 * `supabase` (por defecto) consulta el catálogo `products` con un HEAD count
 * —una fila como máximo, sin traer datos— a través del cliente admin; `postgres`
 * ejecuta `select 1` por la conexión directa compartida. Ambos adaptadores se
 * cargan con import() para que el grafo estático del motor por defecto no
 * incluya drizzle-orm (ver tests/db-architecture.test.ts).
 *
 * El fallo se traduce siempre a `HealthError` con un mensaje genérico: ni la
 * cadena de conexión ni el mensaje del driver salen de este módulo.
 */
import { getDbConfig } from "@/src/shared/config/env";

export class HealthError extends Error {
  readonly code = "DB_UNAVAILABLE";
  readonly status = 503;

  constructor() {
    super("La base de datos no responde.");
    this.name = "HealthError";
  }
}

async function probeSupabase(): Promise<void> {
  const { createAdminClient } = await import("@/src/shared/lib/supabase/server");
  const { error } = await createAdminClient()
    .from("products")
    .select("id", { head: true, count: "exact" })
    .limit(1);
  if (error) throw error;
}

async function probePostgres(): Promise<void> {
  const [{ getDb }, { sql }] = await Promise.all([import("@/src/shared/db/client"), import("drizzle-orm")]);
  await getDb().execute(sql`select 1`);
}

/** Resuelve cuando la base configurada contesta; lanza `HealthError` si no. */
export async function checkDatabase(): Promise<void> {
  try {
    if (getDbConfig().engine === "postgres") await probePostgres();
    else await probeSupabase();
  } catch {
    throw new HealthError();
  }
}
