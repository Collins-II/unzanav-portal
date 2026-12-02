"use client";

import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/client/api";
import { locationImportSchema, MAX_LOCATION_IMPORT_BYTES, type locationFileSchema } from "@/lib/campus/location-import";
import type { CampusId } from "@/lib/campus/geography";
import type { z } from "zod";

type LocationFile = z.input<typeof locationFileSchema>;
type Result = { created: number; skipped: { code: string; name: string; reason: string }[] };

export function LocationImportDialog({ campusId, onClose, onImported }: {
  campusId: CampusId;
  onClose: () => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<LocationFile | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const selection = useRef(0);

  async function selectFile(selected: File | undefined) {
    const current = ++selection.current;
    setFile(null); setResult(null); setError("");
    if (!selected) return;
    if (selected.size > MAX_LOCATION_IMPORT_BYTES) { setError("Choose a JSON file no larger than 2 MiB."); return; }
    try {
      const parsed: unknown = JSON.parse(await selected.text());
      if (current !== selection.current) return;
      const checked = locationImportSchema.safeParse({ campusId, file: parsed });
      if (!checked.success) {
        const issue = checked.error.issues[0];
        setError(`${issue.path.join(".")}: ${issue.message}`);
        return;
      }
      setFile(checked.data.file);
    } catch (error) {
      if (current === selection.current) setError(error instanceof SyntaxError ? "The file must contain valid JSON." : errorMessage(error));
    }
  }

  async function upload() {
    if (!file) return;
    setWorking(true); setError("");
    try {
      const response = await api<Result>("/api/campus/location-import", { body: { campusId, file } });
      setResult(response); setFile(null); onImported();
    } catch (error) { setError(errorMessage(error)); }
    finally { setWorking(false); }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !working) onClose(); }}>
    <DialogContent className="dealer-dialog record-dialog campus-import-dialog" showCloseButton={!working}
      onEscapeKeyDown={(event) => { if (working) event.preventDefault(); }}
      onInteractOutside={(event) => { if (working) event.preventDefault(); }}>
      <DialogTitle>Import campus locations</DialogTitle>
      <DialogDescription>Upload a JSON file for the selected campus. Existing codes and matching campus or unlocated names are skipped, never changed.</DialogDescription>
      {!result && <>
        <p className="import-policy-note">Review map positions and types before importing. OpenStreetMap coordinates may be approximate; teaching-room capacity is not verified. Different mapped features can have the same name.</p>
        {campusId === "main" && <p><a className="text-link" href="/great-east-campus-locations.json" download>Download the Great East Road map data</a></p>}
        <label className="form-field"><span>Locations JSON file</span><input type="file" accept=".json,application/json" disabled={working} onChange={(event) => void selectFile(event.target.files?.[0])} /></label>
        {file && <><p role="status">{file.locations.length} locations ready. Source: {file.source}</p>
          <div className="table-scroll import-preview"><table><thead><tr><th>Name</th><th>Type</th><th>Latitude</th><th>Longitude</th></tr></thead><tbody>
            {file.locations.map((location) => <tr key={location.code}><td>{location.name}</td><td>{location.spaceType}</td><td>{location.latitude}</td><td>{location.longitude}</td></tr>)}
          </tbody></table></div></>}
      </>}
      {result && <div role="status"><p>Imported {result.created} locations; skipped {result.skipped.length} existing records.</p>
        {result.skipped.length > 0 && <ul>{result.skipped.map((item) => <li key={item.code}>{item.name} ({item.code}): {item.reason}</li>)}</ul>}
      </div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="dialog-actions"><button type="button" className="secondary-button" disabled={working} onClick={onClose}>{result ? "Close" : "Cancel"}</button>
        {!result && <button type="button" className="primary-button" disabled={!file || working} onClick={() => void upload()}>{working ? "Importing..." : "Upload locations"}</button>}
      </div>
    </DialogContent>
  </Dialog>;
}
