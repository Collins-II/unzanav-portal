"use client";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** JSON fetch helper for the portal's own API. Redirects to sign-in when the session has expired. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; form?: FormData; timeoutMs?: number } = {}): Promise<T> {
  const controller = init.timeoutMs ? new AbortController() : undefined;
  const timer = controller && setTimeout(() => controller.abort(), init.timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetch(path, {
        method: init.method ?? (init.body !== undefined || init.form ? "POST" : "GET"),
        headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
        cache: "no-store",
        credentials: "same-origin",
        signal: controller?.signal,
      });
    } catch {
      throw new ApiError(0, controller?.signal.aborted ? "The server took too long to respond. Please retry." : "You appear to be offline. Check your connection and try again.");
    }
    if (response.status === 401 && typeof window !== "undefined") {
      window.location.assign(new URL(`/login?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`, window.location.origin).href);
    }
    let payload: unknown;
    try { payload = await response.json(); }
    catch {
      if (controller?.signal.aborted) throw new ApiError(0, "The server took too long to respond. Please retry.");
      throw new ApiError(response.status === 401 ? 401 : 502, response.status === 401 ? "Please sign in to continue." : "The server returned an invalid response. Please try again.");
    }
    if (!response.ok) {
      const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : "Something went wrong. Please try again.";
      throw new ApiError(response.status, message);
    }
    return payload as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/** Downloads rows as a CSV file. Cells that could be interpreted as formulas are escaped. */
export function exportCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map((row) => row.map((value) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
