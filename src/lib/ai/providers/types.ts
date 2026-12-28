import type { z } from "zod";

export type Usage = { input: number; output: number };
/** What kind of work a call is, which decides the Gemini model. */
export type Task = "read" | "write" | "judge";
export type Call<T> = {
  task: Task;
  agent: string;
  system: string;
  input: string;
  schema: z.ZodType<T>;
  effort: "low" | "medium" | "high";
  usage?: Usage;
};
/** One attempt: the answer, still to be checked against the schema, or why it is unusable. Asking again may help with the latter. */
export type Attempt = { value: unknown } | { problem: string };
