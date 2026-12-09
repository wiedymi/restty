import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";

const dist = join(import.meta.dir, "../dist");
const paths = new Set(new Bun.Glob("**/*.d.ts").scanSync({ cwd: dist, absolute: true }));
if (paths.size === 0) throw new Error("No declarations found; build Restty types first.");

for (const path of paths) {
  const content = readFileSync(path, "utf8");
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const edits: Array<{ offset: number; suffix: string }> = [];

  function visit(node: ts.Node) {
    if (ts.isStringLiteral(node)) {
      const parent = node.parent;
      if (
        ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
          parent.moduleSpecifier === node) ||
        (ts.isLiteralTypeNode(parent) &&
          ts.isImportTypeNode(parent.parent) &&
          parent.parent.argument === parent) ||
        (ts.isExternalModuleReference(parent) && parent.expression === node) ||
        (ts.isModuleDeclaration(parent) && parent.name === node)
      ) {
        const specifier = node.text;
        if (/^\.\.?\//.test(specifier) && !/\.(?:[cm]?js|json)$/.test(specifier)) {
          const target = resolve(dirname(path), specifier);
          let suffix: string;
          if (paths.has(`${target}.d.ts`)) {
            suffix = ".js";
          } else if (paths.has(join(target, "index.d.ts"))) {
            suffix = specifier.endsWith("/") ? "index.js" : "/index.js";
          } else {
            throw new Error(`Cannot resolve declaration import ${specifier} in ${path}`);
          }
          // Insert before the closing quote without changing formatting or other strings.
          edits.push({ offset: node.end - 1, suffix });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  let result = content;
  for (const { offset, suffix } of edits.toReversed()) {
    result = result.slice(0, offset) + suffix + result.slice(offset);
  }
  if (result !== content) writeFileSync(path, result);
}
