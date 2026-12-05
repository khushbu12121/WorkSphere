import { z } from "zod";

const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default("postgresql://postgres:postgres@localhost:5432/worksphere"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_ACCESS_SECRET: z.string().min(16).default("dev-access-secret-change-me-please"),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().default(14),
  COOKIE_SECURE: bool,
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  APP_URL: z.string().default("http://localhost:3000"),
  ANALYTICS_URL: z.string().default("http://localhost:8000"),
  SERVICE_SHARED_SECRET: z.string().min(16).default("dev-service-secret-change-me"),
  ANALYTICS_TIMEOUT_MS: z.coerce.number().default(5000),
  REQUEST_TIMEOUT_MS: z.coerce.number().default(10000),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().default(8000),
  EMAIL_MODE: z.enum(["log", "smtp"]).default("log"),
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().default("WorkSphere <no-reply@worksphere.local>"),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("./storage"),
  S3_ENDPOINT: z.string().default("localhost"),
  S3_PORT: z.coerce.number().default(9000),
  S3_USE_SSL: bool,
  S3_ACCESS_KEY: z.string().default("minioadmin"),
  S3_SECRET_KEY: z.string().default("minioadmin"),
  S3_BUCKET: z.string().default("worksphere"),
  WEBHOOK_SECRET: z.string().min(16).default("dev-webhook-secret-change-me"),
  CHAOS_ENABLED: bool,
  QUEUE_INLINE: bool, // test mode: process jobs synchronously without Redis
  LOG_LEVEL: z.string().default("info"),
});

export const env = schema.parse(process.env);
export type Env = typeof env;
