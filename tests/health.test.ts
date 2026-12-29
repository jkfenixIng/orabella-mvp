/**
 * GET /api/v1/health — S5: 200 con {status:"ok"} solo si la base configurada
 * responde; 503 con error en caso contrario, sin filtrar la cadena de conexión.
 * El sondeo se prueba en los dos motores (supabase por defecto y postgres).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/health/route";

const SECRET = "postgresql://orabella:super-secret@db.example.com:5432/postgres";

const supabaseProbe = vi.hoisted(() => ({ mode: "ok" as "ok" | "error" | "throw" }));

vi.mock("@/src/shared/lib/supabase/server", () => ({
  createAdminClient: () => {
    if (supabaseProbe.mode === "throw") throw new Error(`fetch failed for ${SECRET}`);
    const result =
      supabaseProbe.mode === "error"
        ? { data: null, count: null, error: { code: "08006", message: `connection refused: ${SECRET}` } }
        : { data: null, count: 1, error: null };
    return {
      from: () => ({
        select: () => ({
          limit: () => Promise.resolve(result),
        }),
      }),
    };
  },
}));

const postgresProbe = vi.hoisted(() => ({ mode: "ok" as "ok" | "throw" }));

vi.mock("@/src/shared/db/client", () => ({
  getDb: () => ({
    execute: async () => {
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

beforeEach(() => {
  supabaseProbe.mode = "ok";
  postgresProbe.mode = "ok";
  vi.stubEnv("DB_ENGINE", "");
  vi.stubEnv("DATABASE_URL", "");
});

afterEach(() => {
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
});
