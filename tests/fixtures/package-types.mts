import { RESTTY_PLUGIN_API_VERSION, type ResttyPlugin } from "restty";
import { RESTTY_PLUGIN_API_VERSION as esmVersion } from "restty/esm";
import { createHeadlessTerminal } from "restty/headless";
import { createGridState } from "restty/internal";
import { createResttyRuntime } from "restty/internal/runtime";
import { createResttyPaneManager } from "restty/internal/surface";
import { Terminal } from "restty/xterm";

// Assignments to an incompatible type must fail, even with skipLibCheck.
export const version: number = RESTTY_PLUGIN_API_VERSION;
export const aliasedVersion: number = esmVersion;
// @ts-expect-error Restty must not expose its version as any.
export const invalidVersion: symbol = RESTTY_PLUGIN_API_VERSION;
// @ts-expect-error The ESM alias must also retain its declaration types.
export const invalidEsmVersion: symbol = esmVersion;

export const plugin: ResttyPlugin = {
  id: "consumer",
  activate(ctx) {
    ctx.on("pane:created", ({ paneId }) => {
      const validId: number = paneId;
      // @ts-expect-error The callback's payload must not be any.
      const invalidId: string = paneId;
      void [validId, invalidId];
    });
  },
};

const headless = await createHeadlessTerminal({ cols: 80, rows: 24 });
const snapshot = headless.snapshot();
if (snapshot) {
  const cols: number = snapshot.cols;
  // @ts-expect-error Snapshot fields must retain their actual types.
  const invalidCols: string = snapshot.cols;
  void [cols, invalidCols];
}
// @ts-expect-error The headless options do not accept strings for cols.
await createHeadlessTerminal({ cols: "80" });

export const terminal = new Terminal({ cols: 80 });
// @ts-expect-error xterm options must retain their numeric type.
export const invalidTerminal = new Terminal({ cols: "80" });

type IsAny<T> = 0 extends 1 & T ? true : false;
type AssertFalse<T extends false> = T;
export type GridStateIsTyped = AssertFalse<IsAny<typeof createGridState>>;
export type RuntimeIsTyped = AssertFalse<IsAny<typeof createResttyRuntime>>;
export type PaneManagerIsTyped = AssertFalse<IsAny<typeof createResttyPaneManager>>;
