"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

type Listing = {
  _id: string; title: string; description: string; location: string; industry: string; duration: string;
  remote: boolean; blindReview?: boolean; requiredSkills?: string[]; minimumCumulativeAverage?: number | null;
  companyDetails: { name: string; verified: boolean } | null; status: string; reviewRevision?: number;
  reviewReason?: string; applicationDeadline: string; startDate: string;
};
type Data = { listings: Listing[]; hasMore: boolean };

export function OpportunityReview() {
  const [data, setData] = useState<Data | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const load = useCallback(async () => { setData(await api<Data>(`/api/campus/opportunities?page=${page}`)); }, [page]);
  useEffect(() => {
    let active = true;
    api<Data>(`/api/campus/opportunities?page=${page}`).then(result => { if (active) { setData(result); setError(""); } })
      .catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, [page]);

  async function review(listing: Listing, action: "approve" | "reject" | "close") {
    if (action === "close" && !window.confirm("Close this listing? Existing applications remain available.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/opportunities", { method: "PATCH", body: {
        id: listing._id, revision: listing.reviewRevision ?? null, action, reason: reasons[listing._id] ?? "",
      } });
      setNotice(action === "approve" ? "Listing approved." : action === "reject" ? "Listing returned to the employer." : "Listing closed.");
      await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className="mx-auto max-w-5xl space-y-4 p-6">
    <h2 className="text-2xl font-bold">Opportunity review</h2>
    <p>Review submitted internships before publication. Editing a published listing returns it to review; existing applications are retained.</p>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    {!data && !error && <p role="status">Loading opportunities...</p>}
    {data?.listings.length === 0 && <p>No opportunities yet.</p>}
    {data?.listings.map(listing => <details key={listing._id} className="rounded border bg-white p-4">
      <summary className="cursor-pointer font-semibold">{listing.title} · {listing.companyDetails?.name ?? "Company unavailable"} · {listing.status}</summary>
      <div className="mt-3 space-y-2 text-sm">
        <p>Company: {listing.companyDetails?.verified ? "Approved" : "Not approved"}</p>
        <p>{listing.location} · {listing.industry} · {listing.duration} · {listing.remote ? "Remote" : "On site"}</p>
        <p>Deadline: {new Date(listing.applicationDeadline).toLocaleString()} · Start: {new Date(listing.startDate).toLocaleString()}</p>
        <p>Skills: {listing.requiredSkills?.join(", ") || "None specified"} · Minimum C.A: {listing.minimumCumulativeAverage ?? "None"}</p>
        <p>Anonymous initial review: {listing.blindReview ? "Yes" : "No"}</p>
        <p className="whitespace-pre-wrap">{listing.description}</p>
        {listing.reviewReason && <p>Previous feedback: {listing.reviewReason}</p>}
      </div>
      {listing.status === "pending_review" && <div className="mt-4 space-y-2">
        <label className="block text-sm">Feedback required when rejecting<textarea className="mt-1 block w-full rounded border p-2" maxLength={1000} value={reasons[listing._id] ?? ""} onChange={event => setReasons({ ...reasons, [listing._id]: event.target.value })} /></label>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void review(listing, "approve")} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">Approve and publish</button>
          <button type="button" disabled={busy || !reasons[listing._id]?.trim()} onClick={() => void review(listing, "reject")} className="rounded border px-4 py-2 disabled:opacity-50">Return with feedback</button></div>
      </div>}
      {listing.status === "active" && <button type="button" disabled={busy} onClick={() => void review(listing, "close")} className="mt-4 rounded border px-4 py-2 disabled:opacity-50">Close listing</button>}
    </details>)}
    {data && <div className="flex items-center gap-3">
      <button type="button" className="rounded border px-3 py-1 disabled:opacity-50" disabled={busy || page === 1} onClick={() => { setData(null); setPage(page - 1); }}>Previous</button>
      <span>Page {page}</span>
      <button type="button" className="rounded border px-3 py-1 disabled:opacity-50" disabled={busy || !data.hasMore} onClick={() => { setData(null); setPage(page + 1); }}>Next</button>
    </div>}
  </section>;
}
