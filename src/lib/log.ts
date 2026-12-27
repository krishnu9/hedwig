/* One line per event. LOG_FORMAT=json suits a log collector; otherwise lines are meant to be read in a terminal. */
type Level = "info" | "warn" | "error";
type Details = Record<string, unknown>;

/** What went wrong, without the data involved: a failed query's message otherwise lists its values, which here are resumes. */
export function describeError(e: unknown): Details {
  if (!(e instanceof Error)) return { error: String(e) };
  const withoutValues = (s: string) => s.replace(/\nparams:[\s\S]*?(?=\n {4}at |$)/, "");
  const { code } = e as { code?: unknown };
  return {
    error: withoutValues(e.message),
    ...(typeof code === "string" ? { code } : {}),
    ...(e.stack ? { stack: withoutValues(e.stack) } : {}),
    ...(e.cause ? { cause: describeError(e.cause) } : {}),
  };
}

function write(level: Level, message: string, details: Details = {}) {
  const out = level === "info" ? console.log : level === "warn" ? console.warn : console.error;
  if (process.env.LOG_FORMAT === "json") return out(JSON.stringify({ time: new Date().toISOString(), level, message, ...details }));
  const { stack, ...rest } = details;
  out([message, Object.keys(rest).length ? JSON.stringify(rest) : "", typeof stack === "string" ? `\n${stack}` : ""].filter(Boolean).join(" "));
}

export const log = {
  info: (message: string, details?: Details) => write("info", message, details),
  warn: (message: string, details?: Details) => write("warn", message, details),
  error: (message: string, e?: unknown, details?: Details) => write("error", message, { ...details, ...(e === undefined ? {} : describeError(e)) }),
};
