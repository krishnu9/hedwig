import { AI } from "./config";
import { UserError } from "./errors";
import { askApi } from "./providers/api";
import { askCli } from "./providers/cli";
import type { Call } from "./providers/types";

export { UserError } from "./errors";
export type { Usage } from "./providers/types";

/** One agent call that returns validated data. Bad output is retried once. */
export async function callAgent<T>(call: Call<T>): Promise<T> {
  const ask = AI.mode === "live" ? askApi : askCli;
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await ask(call);
    if ("problem" in a) { last = a.problem; continue; }
    const r = call.schema.safeParse(a.value);
    if (r.success) return r.data;
    last = r.error.message;
  }
  console.error(`${call.agent}: ${last}`);
  throw new UserError("Claude's answer was incomplete twice in a row. Try again.");
}
