// The API speaks snake_case and the app's view models are camelCase. Newer services (career, Copilot, gigs,
// screening) convert whole responses with camelize instead of mapping every field by hand; their types in
// types/*.ts describe the camelCase result. Only keys change: values, including strings that look like keys, never do.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function camel(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

function snake(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function convert(value: unknown, rename: (key: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => convert(item, rename));
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [rename(key), convert(item, rename)]));
  }
  return value;
}

/** An API response with camelCase keys, at every depth. */
export function camelize<T>(value: unknown): T {
  return convert(value, camel) as T;
}

/** A request body with snake_case keys, at every depth. */
export function snakeize(value: unknown): Json {
  return convert(value, snake) as Json;
}
