/**
 * Map driver/Prisma failures to short, non-sensitive machine reasons.
 * Never include connection strings, hosts, or passwords.
 */

export function classifyDbError(err: unknown): string {
  const anyErr = err as {
    code?: string | number;
    name?: string;
    message?: string;
    cause?: unknown;
  } | null;

  const code = anyErr?.code != null ? String(anyErr.code) : "";
  const name = anyErr?.name ?? "";
  const message = (anyErr?.message ?? String(err ?? "")).toLowerCase();

  if (code === "MODULE_NOT_FOUND" || message.includes("cannot find module 'pg'")) {
    return "pg_module_missing";
  }
  if (code === "ECONNREFUSED") return "db_conn_refused";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "db_host_not_found";
  if (code === "ETIMEDOUT" || code === "ERR_SOCKET_CONNECTION_TIMEOUT") return "db_conn_timeout";
  if (code === "28P01" || code === "28000" || message.includes("password authentication failed")) {
    return "db_auth_failed";
  }
  if (code === "3D000") return "db_missing";
  if (code === "57P03" || message.includes("the database system is starting up")) {
    return "db_starting";
  }
  if (
    message.includes("ssl") ||
    message.includes("tls") ||
    message.includes("certificate") ||
    code === "ERR_TLS_CERT_ALTNAME_INVALID"
  ) {
    return "db_ssl_required";
  }
  if (message.includes("timeout") && message.includes("lock")) return "db_lock_timeout";
  if (message.includes("too many clients") || code === "53300") return "db_too_many_clients";
  if (message.includes("does not exist") && message.includes("relation")) {
    return "schema_missing_table";
  }

  const safeCode = code && /^[A-Za-z0-9_.-]{1,32}$/.test(code) ? code : "";
  const safeName = name && /^[A-Za-z0-9_.-]{1,40}$/.test(name) ? name : "Error";
  return safeCode ? `db_error:${safeName}:${safeCode}` : `db_error:${safeName}`;
}

export function redactDbMessage(value: unknown): string {
  const text = value instanceof Error ? `${value.name}: ${value.message}` : String(value ?? "");
  return text
    .replace(/postgres(ql)?:\/\/[^\s"']+/gi, "postgres://[redacted]")
    .replace(/password[=:][^\s&]+/gi, "password=[redacted]")
    .slice(0, 300);
}
