import { log } from "@/lib/log";
import { AI } from "./config";
import { UserError } from "./errors";
import { askCli } from "./providers/cli";
import { askGemini } from "./providers/gemini";
import type { Call } from "./providers/types";

export type { Usage } from "./providers/types";

/** One agent call that returns validated data. Bad output is retried once. */
export async function callAgent<T>(call: Call<T>): Promise<T> {
  const ask = AI.mode === "live" ? askGemini : askCli;
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await ask(call);
    if ("problem" in a) { last = a.problem; continue; }
    const r = call.schema.safeParse(a.value);
    if (r.success) return r.data;
    last = r.error.message;
  }
  log.error("Unusable answer twice", undefined, { agent: call.agent, reason: last });
  throw new UserError("The AI's answer was incomplete twice in a row. Try again.");
}
