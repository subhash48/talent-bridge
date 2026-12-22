// Lets `npm test` load the Studio's TypeScript the way Sanity's build does: a relative import without an extension is
// the .ts (or .tsx) file next to it. React components (.tsx) are replaced by empty stand-ins of the same names, so the
// schema and configuration can be checked on plain Node without a browser.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, next) {
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:") && !/\.\w+$/.test(specifier)) {
      const base = fileURLToPath(new URL(specifier, context.parentURL));
      const file = [`${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(candidate));
      if (file) return next(pathToFileURL(file).href, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".tsx") && url.startsWith("file:")) {
      const names = [...readFileSync(fileURLToPath(url), "utf8").matchAll(/export (?:async )?(?:function|const) (\w+)/g)].map((match) => match[1]);
      const source = names.map((name) => `export const ${name} = () => null;`).join("\n");
      return { format: "module", source, shortCircuit: true };
    }
    return next(url, context);
  },
});
