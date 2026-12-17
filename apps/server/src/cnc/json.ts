/**
 * The bun-sql driver can hand a jsonb column back as a JSON string (and stores objects as a JSON
 * string inside jsonb). Read through either shape.
 */
export function parseJson(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch (err) {
      throw new Error(`Stored JSON is not valid: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return value;
}
