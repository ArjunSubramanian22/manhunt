/** Refuse anything that could point the harness at a live project. The default target is in-memory. */
export function assertRemoteAllowed(specifier: string): void {
  if (process.env.MANHUNT_ALLOW_REMOTE !== "1") {
    throw new Error(
      `Refusing to load adapter "${specifier}". The harness defaults to the in-memory backend. Set MANHUNT_ALLOW_REMOTE=1 only for a disposable non-production project.`,
    );
  }
  if (process.env.MANHUNT_ENV === "production") {
    throw new Error("Refusing to run because MANHUNT_ENV=production. This harness does not target production data.");
  }
  const url = process.env.SUPABASE_URL ?? "";
  if (/prod|live/i.test(url)) {
    throw new Error("Refusing to run because SUPABASE_URL looks like a production project.");
  }
}
