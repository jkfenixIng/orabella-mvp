/**
 * Comprobación de vida de la base configurada (DB_ENGINE), para
 * `GET /api/v1/health` (S5: 200 solo si la base contesta).
 *
 * `supabase` (por defecto) consulta el catálogo `products` con un HEAD sin
 * conteo —solo comprueba que la tabla responde— a través del cliente admin;
 * `postgres` ejecuta `select 1` por la conexión directa compartida. Ambos
 * adaptadores se cargan con import() para que el grafo estático del motor por
 * defecto no incluya drizzle-orm (ver tests/db-architecture.test.ts).
 *
 * Los dos sondeos tienen deadline (S7): si la base acepta la conexión pero no
 * contesta, el sondeo se corta y la ruta responde 503 dentro del contrato en
 * vez de agotar el timeout de la plataforma.
 *
 * El fallo se registra en el servidor con campos estructurados (motor, motivo,
 * código y nombre del error) sin mensajes del driver —que pueden arrastrar la
 * cadena de conexión— y se traduce siempre a `HealthError` con un mensaje
 * genérico: ni la cadena de conexión ni el mensaje del driver salen de este
 * módulo.
 */
import { getDbConfig } from "@/src/shared/config/env";

/** Deadline de un sondeo: agotado, la ruta contesta 503 en vez de colgarse. */
const PROBE_TIMEOUT_MS = 5_000;

export class HealthError extends Error {
  readonly code = "DB_UNAVAILABLE";
  readonly status = 503;

  constructor() {
    super("La base de datos no responde.");
    this.name = "HealthError";
  }
}

/** El sondeo no terminó dentro del deadline. */
class ProbeTimeoutError extends Error {
  constructor() {
    super("Database probe timed out.");
    this.name = "ProbeTimeoutError";
  }
}

/**
 * Ejecuta el sondeo con un deadline acotado. El `signal` se aborta al vencer
 * (el driver que lo soporte cancela la petición) y además la carrera garantiza
 * el rechazo aunque el driver no lo haga, para que la ruta nunca quede colgada.
 */
async function withDeadline<T>(start: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ProbeTimeoutError());
    }, PROBE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([start(controller.signal), deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function probeSupabase(signal: AbortSignal): Promise<void> {
  const { createAdminClient } = await import("@/src/shared/lib/supabase/server");
  const { error } = await createAdminClient()
    .from("products")
    .select("id", { head: true })
    .abortSignal(signal);
  if (error) throw error;
}

async function probePostgres(): Promise<void> {
  const [{ getDb }, { sql }] = await Promise.all([import("@/src/shared/db/client"), import("drizzle-orm")]);
  await getDb().execute(sql`select 1`);
}

/** Diagnóstico seguro: nunca incluye el mensaje del driver ni la conexión. */
function logProbeFailure(engine: string, error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  console.error("[health] database probe failed", {
    engine,
    reason: error instanceof ProbeTimeoutError ? "timeout" : "error",
    code: typeof code === "string" ? code : null,
    name: error instanceof Error ? error.name : null,
  });
}

/** Resuelve cuando la base configurada contesta; lanza `HealthError` si no. */
export async function checkDatabase(): Promise<void> {
  let engine = "unknown";
  try {
    const config = getDbConfig();
    engine = config.engine;
    if (config.engine === "postgres") await withDeadline(() => probePostgres());
    else await withDeadline((signal) => probeSupabase(signal));
  } catch (error) {
    logProbeFailure(engine, error);
    throw new HealthError();
  }
}
