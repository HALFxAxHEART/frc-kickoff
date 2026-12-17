/**
 * Make the value for CNC_SETTINGS_PIN_HASH:   bun run apps/server/src/cnc/hash-pin.ts <pin>
 * Prints only the argon2id hash. The PIN itself is never printed or logged.
 */
const pin = process.argv[2];
if (!pin || pin.length < 6) {
  console.error("Usage: bun run apps/server/src/cnc/hash-pin.ts <pin>   (the PIN must be at least 6 characters)");
  process.exit(1);
}
console.log(await Bun.password.hash(pin, { algorithm: "argon2id" }));
