import type { ClientConfig } from "pg";

/**
 * Build a pg Client/Pool config from DATABASE_URL without logging it.
 * Hosted Cursor Postgres usually needs TLS; local often does not.
 */
export function pgConnectionConfig(connectionString: string): ClientConfig {
  const url = connectionString.trim();
  const config: ClientConfig = {
    connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || url,
    connectionTimeoutMillis: 10_000,
  };

  const hasSslMode = /[?&]sslmode=/i.test(url);
  const hosted = Boolean(process.env.CURSOR_APP_ID);
  if (!hasSslMode && (hosted || process.env.PGSSLMODE === "require")) {
    // Platform URLs sometimes omit sslmode; force TLS on hosted.
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}
