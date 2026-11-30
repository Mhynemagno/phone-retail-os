import "server-only";
import { z } from "zod";

export function serverEnv(): { SUPABASE_SECRET_KEY: string } {
  const result = z.object({ SUPABASE_SECRET_KEY: z.string().min(1) }).safeParse(process.env);
  if (!result.success) {
    throw new Error("Missing environment variable: SUPABASE_SECRET_KEY (server-only). See .env.example.");
  }
  return { SUPABASE_SECRET_KEY: result.data.SUPABASE_SECRET_KEY };
}
