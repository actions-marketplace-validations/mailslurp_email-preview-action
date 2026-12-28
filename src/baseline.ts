import type { FilePreview } from "./report.ts";

export interface VisualCheck {
  status: "compared" | "no baseline" | "unavailable";
  clients: { label: string; result: string; regions: number; areas: string[] }[];
  sourceChanges: number | null;
}

// One configured group per email and variant. Never guess membership from a subject.
export function groups(input: string, files: string[]): Map<string, string> {
  if (!input) return new Map();
  const values = input.startsWith("{")
    ? JSON.parse(input)
    : files.length === 1
      ? { [files[0]!]: input }
      : null;
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values) ||
    Object.values(values).some(
      (id) => typeof id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id),
    ) ||
    Object.keys(values).some((key) => !files.includes(key))
  ) {
    throw new Error(
      "Use a version group UUID for one email or a JSON map from matched file paths to group UUIDs.",
    );
  }
  return new Map(Object.entries(values));
}

export async function compareVersion(
  preview: FilePreview,
  groupId: string,
  apiKey: string,
  request: typeof fetch = fetch,
): Promise<VisualCheck> {
  const empty = { clients: [], sourceChanges: null };
  const run = preview.runId;
  if (!run) return { ...empty, status: "unavailable" };
  const url = "https://api.mailslurp.com/account/device-preview-versions";
  async function call(path: string, body?: object) {
    const response = await request(url + path, {
      method: body ? "POST" : "GET",
      headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(35000),
    });
    if (!response.ok) throw new Error("Preview comparison unavailable");
    return response.json();
  }
  try {
    const path = "/" + encodeURIComponent(run);
    const version = (await call(path)).version ?? (await call("", { groupId, runIds: [run] }));
    if (version.groupId !== groupId) throw new Error("Wrong group");
    if (!version.baselineId) return { ...empty, status: "no baseline" };
    const result = await call(path + "/evidence");
    if (result.baselineId !== version.baselineId || !result.pairs?.length)
      throw new Error("Stale comparison");
    const clients = result.pairs.map(
      (p: {
        label: string;
        regions: { top: number; bottom: number }[];
        expected: boolean;
        unchecked?: string;
      }) => ({
        label: p.label,
        regions: p.regions.length,
        areas: p.regions
          .filter((r) => Number.isInteger(r.top) && Number.isInteger(r.bottom))
          .map((r) => r.top + "–" + r.bottom + " px"),
        result: p.unchecked
          ? "Unchecked"
          : p.regions.length
            ? p.expected
              ? "Expected"
              : "Changed"
            : "Matched",
      }),
    );
    return { status: "compared", clients, sourceChanges: result.source?.length ?? null };
  } catch {
    // Never include private source values or API error bodies in the GitHub log.
    return { ...empty, status: "unavailable" };
  }
}
