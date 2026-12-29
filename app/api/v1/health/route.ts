import { z } from "zod";
import { fail, ok } from "@/src/shared/lib/api-response";
import { HealthError, checkDatabase } from "@/src/features/health/service";

const healthDataSchema = z.object({
  status: z.literal("ok"),
});

const healthResponseSchema = z.object({
  success: z.literal(true),
  data: healthDataSchema,
});

/**
 * GET /api/v1/health — público (middleware.ts). Responde 200 con
 * `{status:"ok"}` solo si la base configurada contesta; 503 si no (S5).
 */
export async function GET() {
  try {
    await checkDatabase();
    const payload = healthResponseSchema.parse({
      success: true as const,
      data: { status: "ok" as const },
    });
    return ok(payload.data);
  } catch (error) {
    if (error instanceof HealthError) return fail(error.code, error.message, error.status);
    return fail("INTERNAL", "Error interno.", 500);
  }
}
