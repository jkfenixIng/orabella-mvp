/**
 * GET /api/v1/health — S5: 200 con {status:"ok"} solo si la base configurada
 * responde; 503 con error en caso contrario, sin filtrar la cadena de conexión.
 * El sondeo se prueba en los dos motores (supabase por defecto y postgres).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/health/route";

const SECRET = "postgresql://orabella:super-secret@db.example.com:5432/postgres";

const supabaseProbe = vi.hoisted(() => ({
  mode: "ok" as "ok" | "error" | "throw" | "never",
  calls: [] as { method: string; args: unknown[] }[],
}));

vi.mock("@/src/shared/lib/supabase/server", () => ({
  createAdminClient: () => {
    if (supabaseProbe.mode === "throw") throw new Error(`fetch failed for ${SECRET}`);
    const result =
      supabaseProbe.mode === "error"
        ? { data: null, count: null, error: { code: "08006", message: `connection refused: ${SECRET}` } }
        : { data: null, count: 1, error: null };
    const resultPromise =
      supabaseProbe.mode === "never" ? new Promise<never>(() => undefined) : Promise.resolve(result);
    return {
      from: (table: string) => {
        supabaseProbe.calls.push({ method: "from", args: [table] });
        return {
          select: (...args: unknown[]) => {
            supabaseProbe.calls.push({ method: "select", args });
            const builder = {
              limit: (...limitArgs: unknown[]) => {
                supabaseProbe.calls.push({ method: "limit", args: limitArgs });
                return resultPromise;
              },
              abortSignal: (signal: AbortSignal) => {
                supabaseProbe.calls.push({ method: "abortSignal", args: [signal] });
                return builder;
              },
              then: (
                resolve: (value: typeof result) => unknown,
                reject?: (reason: unknown) => unknown,
              ) => resultPromise.then(resolve, reject),
            };
            return builder;
          },
        };
      },
    };
  },
}));

const postgresProbe = vi.hoisted(() => ({ mode: "ok" as "ok" | "throw" | "never" }));

vi.mock("@/src/shared/db/client", () => ({
  getDb: () => ({
    execute: async () => {
      if (postgresProbe.mode === "never") return new Promise<never>(() => undefined);
      if (postgresProbe.mode === "throw") throw new Error(`connect ECONNREFUSED ${SECRET}`);
      return { rows: [{ "?column?": 1 }] };
    },
  }),
}));

const FAILURE = {
  success: false,
  code: "DB_UNAVAILABLE",
  message: "La base de datos no responde.",
};

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  supabaseProbe.mode = "ok";
  supabaseProbe.calls.length = 0;
  postgresProbe.mode = "ok";
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("DB_ENGINE", "");
  vi.stubEnv("DATABASE_URL", "");
});

afterEach(() => {
  consoleError.mockRestore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("GET /api/v1/health", () => {
  it("con la base supabase respondiendo devuelve 200 con status ok", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: { status: "ok" },
    });
  });

  it("con la base supabase devolviendo error devuelve 503 sin filtrar secretos", async () => {
    supabaseProbe.mode = "error";

    const response = await GET();

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual(FAILURE);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(JSON.stringify(body)).not.toContain("orabella");
  });

  it("cuando el cliente supabase lanza devuelve 503 sin filtrar secretos", async () => {
    supabaseProbe.mode = "throw";

    const response = await GET();

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual(FAILURE);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it("con DB_ENGINE=postgres y la base respondiendo devuelve 200 con status ok", async () => {
    vi.stubEnv("DB_ENGINE", "postgres");
    vi.stubEnv("DATABASE_URL", SECRET);

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: { status: "ok" },
    });
  });

  it("con DB_ENGINE=postgres y la base caída devuelve 503 sin filtrar secretos", async () => {
    vi.stubEnv("DB_ENGINE", "postgres");
    vi.stubEnv("DATABASE_URL", SECRET);
    postgresProbe.mode = "throw";

    const response = await GET();

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual(FAILURE);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it("con una configuración inválida devuelve 503 con el error genérico", async () => {
    vi.stubEnv("DB_ENGINE", "mysql");

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual(FAILURE);
  });

  it("la sonda de supabase no pide conteo exacto: solo comprueba existencia", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    const select = supabaseProbe.calls.find((call) => call.method === "select");
    expect(select?.args[0]).toBe("id");
    expect(select?.args[1]).toEqual({ head: true });
    expect(JSON.stringify(supabaseProbe.calls)).not.toContain("count");
  });

  it("una sonda supabase que nunca responde se corta por deadline y devuelve 503", async () => {
    vi.useFakeTimers();
    supabaseProbe.mode = "never";
    const responses: Array<Awaited<ReturnType<typeof GET>>> = [];

    void GET().then((value) => responses.push(value));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(responses).toHaveLength(1);
    expect(responses[0].status).toBe(503);
    await expect(responses[0].json()).resolves.toEqual(FAILURE);
    expect(consoleError.mock.calls[0]?.[1]).toMatchObject({ engine: "supabase", reason: "timeout" });
  });

  it("una sonda postgres que nunca responde se corta por deadline y devuelve 503", async () => {
    vi.useFakeTimers();
    vi.stubEnv("DB_ENGINE", "postgres");
    vi.stubEnv("DATABASE_URL", SECRET);
    postgresProbe.mode = "never";
    const responses: Array<Awaited<ReturnType<typeof GET>>> = [];

    void GET().then((value) => responses.push(value));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(responses).toHaveLength(1);
    expect(responses[0].status).toBe(503);
    await expect(responses[0].json()).resolves.toEqual(FAILURE);
    expect(consoleError.mock.calls[0]?.[1]).toMatchObject({ engine: "postgres", reason: "timeout" });
  });

  it("registra el fallo en el servidor, estructurado y sin secretos, mientras el cuerpo sigue genérico", async () => {
    supabaseProbe.mode = "error";

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual(FAILURE);
    expect(consoleError).toHaveBeenCalledTimes(1);
    const [label, details] = consoleError.mock.calls[0] ?? [];
    expect(label).toBe("[health] database probe failed");
    expect(details).toMatchObject({ engine: "supabase", reason: "error", code: "08006" });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("orabella");
  });
});
