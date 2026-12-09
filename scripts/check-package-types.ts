import { $ } from "bun";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dir = await mkdtemp(join(tmpdir(), "restty-package-types-"));
try {
  // Pack the already built output without rerunning prepublishOnly.
  const [{ filename }]: Array<{ filename: string }> =
    await $`npm pack --ignore-scripts --json --pack-destination ${dir}`.cwd(root).quiet().json();
  await $`npm install --ignore-scripts --no-audit --no-fund --no-package-lock --prefix ${dir} ${join(dir, filename)}`;

  const tsc = join(root, "node_modules/typescript/bin/tsc");
  const config = join(dir, "tsconfig.json");
  await copyFile(join(root, "tests/fixtures/package-types.mts"), join(dir, "package-types.mts"));
  for (const mode of ["NodeNext", "Node16"]) {
    await writeFile(
      config,
      JSON.stringify({
        compilerOptions: {
          strict: true,
          noEmit: true,
          target: "ES2022",
          module: mode,
          moduleResolution: mode,
          types: [],
        },
        files: ["package-types.mts"],
      }),
    );
    await $`node ${tsc} -p ${config}`.cwd(dir);
    console.log(`Packed Restty declarations passed under ${mode}.`);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
