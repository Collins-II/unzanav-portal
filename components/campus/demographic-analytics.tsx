"use client";

import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

export function DemographicAnalytics() {
  const [groups, setGroups] = useState<{ ageBand: string; countRange: string }[] | null>(null);
  const [error, setError] = useState("");
  async function load() {
    setError("");
    try {
      const result = await api<{ groups: { ageBand: string; countRange: string }[] }>("/api/campus/demographic-analytics");
      setGroups(result.groups);
    } catch (error) { setError(errorMessage(error)); }
  }
  return <section className="dealer-panel">
    <div className="panel-heading"><div><h2>Opt-in age-band analytics</h2><p>Administrators only. Counts are ranges; groups below 10 are suppressed. Repeated reports may still reveal changes, so do not redistribute them.</p></div></div>
    <button className="secondary-button" onClick={() => void load()}>Load analytics</button>
    {error && <p role="alert">{error}</p>}
    {groups?.length === 0 && <p>No groups meet the reporting threshold.</p>}
    {groups && groups.length > 0 && <ul>{groups.map(group => <li key={group.ageBand}>{group.ageBand}: {group.countRange}</li>)}</ul>}
  </section>;
}
