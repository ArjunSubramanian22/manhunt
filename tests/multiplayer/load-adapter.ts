import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import type { AdapterFactory, BackendFactory } from "./adapter";
import { createMemoryBackend } from "./memory-backend";
import { assertRemoteAllowed } from "./safety";
import { createUnimplementedBackend } from "./unimplemented";

export interface LoadedAdapter {
  name: string;
  factory: BackendFactory;
  target: string;
}

export async function loadAdapter(specifier: string): Promise<LoadedAdapter> {
  if (specifier === "memory") {
    return {
      name: "memory",
      target: "in-memory (no network, no database)",
      factory: (ctx) => createMemoryBackend(ctx),
    };
  }
  if (specifier === "unimplemented") {
    return {
      name: "unimplemented",
      target: "unimplemented stub",
      factory: () => createUnimplementedBackend(),
    };
  }
  assertRemoteAllowed(specifier);
  const loaded = (await import(pathToFileURL(resolve(specifier)).href)) as {
    default?: AdapterFactory;
    factory?: AdapterFactory;
  };
  const adapter = loaded.default ?? loaded.factory;
  if (!adapter || typeof adapter.create !== "function") {
    throw new Error("Adapter module must default-export { create(context) } satisfying AdapterFactory.");
  }
  return {
    name: specifier,
    target: "remote adapter (creates rows, does not delete them)",
    factory: (ctx) => adapter.create(ctx),
  };
}
