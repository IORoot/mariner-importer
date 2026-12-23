/** Finds the other services that a setting names. What it finds is only ever compared with names already known. */

/** Settings whose whole value may be a host: `DB_HOST`, `REDIS_URL`, `bootstrapServers`. */
const HOLDS_HOST =
  /(hosts?|host_?names?|addr|address(es)?|servers?|ur[il]s?|endpoints?|brokers?|nodes?|seeds?|peers?|dsn|service|upstreams?|targets?)$/i;
/** `postgres:16` is an image there, not a port. */
const NEVER = /(image|version|tag|password|passwd|secret|token)$/i;

/** Settings that say where to send traces and errors, which every service may have. */
const TELEMETRY = /^(OTEL|OTLP|JAEGER|ZIPKIN|SENTRY|STATSD|DD)_/;
/** What to call the Links that telemetry settings are the only reason for; nothing for any other setting. */
export const telemetryLink = (setting: string): string | undefined =>
  TELEMETRY.test(setting) ? "telemetry links" : undefined;

const NAME = String.raw`[a-z0-9][\w-]*(?:\.[\w-]+)*\.?`;
const PATTERNS = [
  // In a URL.
  new RegExp(String.raw`//(${NAME})`, "gi"),
  // With a port, by itself or in a list.
  new RegExp(String.raw`(?<![\w.:/-])(${NAME})(?=:\d{2,5}(?![\w.]))`, "gi"),
  // In a connection string.
  new RegExp(String.raw`\b(?:host|server|address|data source)\s*=\s*(?:tcp:)?(${NAME})`, "gi"),
];

/** Every name in a setting's value that may be a host. */
export const hostsIn = (value: string, setting = ""): Set<string> => {
  const found = new Set<string>();
  if (NEVER.test(setting)) return found;
  // User names and passwords come before an `@`.
  const bare = value.replace(/(\/\/|^|[\s,;"'])[^\s/@,;"']+@/g, "$1").replace(/[^\s@(]*@?\btcp\(/g, "");
  for (const pattern of PATTERNS) for (const match of bare.matchAll(pattern)) found.add(match[1]!.replace(/\.$/, ""));
  if (HOLDS_HOST.test(setting))
    for (const one of bare.split(/[\s,;|"'[\]]+/)) if (new RegExp(`^${NAME}$`, "i").test(one)) found.add(one);
  return found;
};

/** The same for a whole configuration file, whatever its format. */
export const hostsInFile = (text: string): Set<string> => {
  const found = new Set<string>();
  for (const line of text.split("\n")) {
    if (/^\s*(#|;|\/\/|--)/.test(line)) continue;
    const [, setting, value] = /^[\s-]*["']?([\w.-]+)["']?\s*(?:[:=]\s|=|:$)\s*(.*)$/.exec(line) ?? [];
    for (const host of value === undefined ? hostsIn(line) : hostsIn(value, setting)) found.add(host);
  }
  return found;
};
