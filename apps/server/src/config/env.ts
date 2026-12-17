import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  // CNC part checker (/cnc). All optional, safe defaults.
  /** shared folder where the network-less geometry worker picks up STEP files (see docs/cnc-ops.md) */
  GEOMETRY_QUEUE_DIR: z.string().min(1).default("/data/cnc/queue"),
  CNC_DATA_DIR: z.string().min(1).default("/data/cnc"),
  CNC_MAX_UPLOAD_MB: z.coerce.number().positive().default(50),
  CNC_DISK_MAX_PCT: z.coerce.number().min(1).max(100).default(85),
  /** how many proxies sit in front (Traefik = 1): the client IP is that many hops from the right of X-Forwarded-For */
  CNC_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  /** folder with selftest-plate.step + selftest-plate.expected.json (committed by the geometry service) */
  CNC_SELFTEST_DIR: z.string().optional(),
  GLITCHTIP_DSN: z.string().optional(),
});

/** Fails fast at boot rather than misbehaving later on missing/malformed config. */
export const env = envSchema.parse(process.env);
export type Env = typeof env;
