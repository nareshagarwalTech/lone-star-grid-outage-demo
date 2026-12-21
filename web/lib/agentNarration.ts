// Plain-English layer for the Agents page: step names, a live narrator, and guardrail rule names.
import type { AgentEvent } from "./types";

export interface StepInfo { plain: string; doing: string; why: string }

export const STEPS: Record<string, StepInfo> = {
  guardrail_in: { plain: "Safety check on the request", doing: "Checking the request is safe and allowed",
    why: "Stops tricks like 'ignore your rules' or 'send the crews now' before anything else happens." },
  scan_anomalies: { plain: "Find suspicious records", doing: "Scanning outage records for impossible values (more customers out than served, outages over 7 days)",
    why: "Bad outage records would teach the model the wrong lessons." },
  load_storm_context: { plain: "Gather storm facts", doing: "Collecting the forecast, risk scores and patrol plan for this storm",
    why: "The AI only writes from facts the system already holds, not from memory." },
  retrieve_sops: { plain: "Look up procedures", doing: "Finding the company procedures (SOPs) that apply",
    why: "Every recommendation has to cite a real procedure." },
  propose_quarantine: { plain: "AI writes a proposal", doing: "Claude is drafting a fix-up proposal in a fixed format",
    why: "A fixed format lets the system check every item automatically." },
  draft_briefing: { plain: "AI writes the briefing", doing: "Claude is drafting the storm briefing in a fixed format",
    why: "Saves the duty officer the time to write it from scratch." },
  validate_proposal: { plain: "Double-check the proposal", doing: "Checking every record it names really exists and the rules are followed",
    why: "If anything is invented or wrong, the AI is sent back to try again." },
  validate_and_guardrail_out: { plain: "Double-check the draft", doing: "Checking facts, citations and that nothing unsafe is recommended",
    why: "The AI may suggest, never act: no dispatching crews, switching equipment or contacting customers." },
  evaluate_draft: { plain: "Score the quality", doing: "Scoring the draft: are sources real, are names real, is it within policy",
    why: "Gives the human reviewer a quick trust signal." },
  human_approval_gate: { plain: "Wait for a person", doing: "Paused: waiting for a person to approve, edit or reject",
    why: "Nothing changes in the real world until a person says yes." },
  execute_approved_quarantine: { plain: "Apply the approved fix", doing: "Moving the approved records to quarantine (original rows kept for review)",
    why: "Only runs after approval." },
  issue_briefing: { plain: "Publish the briefing", doing: "Issuing the approved briefing",
    why: "Only runs after approval." },
  audit_log: { plain: "Record everything", doing: "Writing an audit record of what happened and who decided",
    why: "Every action can be traced later." },
};

const n = (x: unknown) => (typeof x === "number" ? x : 0);

/** One plain-English line per meaningful event, or null to skip it. */
export function narrate(e: AgentEvent, graph: string): { text: string; tone: "info" | "ok" | "warn" | "bad" | "ask" } | null {
  const node = e.node as string | undefined;
  switch (e.event) {
    case "run_start":
      return { text: graph === "steward" ? "Started: the data-quality assistant will look for bad outage records and propose a fix."
        : "Started: the briefing assistant will prepare a storm briefing for the duty officer.", tone: "info" };
    case "node_start":
      return node && STEPS[node] && node !== "human_approval_gate" ? { text: `${STEPS[node].doing}…`, tone: "info" } : null;
    case "guardrail": {
      const blocked = Boolean(e.blocked);
      if (e.stage === "input") return blocked
        ? { text: `Request refused: it asked for something the assistant is not allowed to do (${plainReasons(e.reasons as string[]).join(", ")}).`, tone: "bad" }
        : { text: "The request is safe. Continuing.", tone: "ok" };
      return blocked ? { text: "The draft contained an unsafe instruction, so it was stopped.", tone: "bad" }
        : { text: "The draft stays within what the assistant is allowed to recommend.", tone: "ok" };
    }
    case "anomalies":
      return { text: `Found ${n(e.count)} suspicious outage record${n(e.count) === 1 ? "" : "s"}.`, tone: n(e.count) ? "warn" : "ok" };
    case "rag_hits": {
      const hits = (e.hits as { doc_id: string; title: string }[]) || [];
      return { text: `Found ${hits.length} relevant procedures, e.g. “${hits[0]?.title ?? ""}”.`, tone: "info" };
    }
    case "cache_status":
      return e.hit ? { text: "Reused an identical earlier draft (same storm, same model), which saves time and cost.", tone: "ok" }
        : e.bypass ? { text: "Writing a fresh draft (cache skipped on request).", tone: "info" } : null;
    case "retry":
      return { text: `The double-check found a problem, so the AI was sent back to fix it (attempt ${n(e.attempt)}): ${firstError(e.errors)}`, tone: "warn" };
    case "validation_failed":
      return { text: "The AI could not produce a fully valid draft; it goes to a person with the issues flagged.", tone: "warn" };
    case "eval_scores": {
      const g = n(e.citation_groundedness), f = n(e.entity_faithfulness);
      const ok = g >= 0.99 && f >= 0.99 && e.policy_compliance === "PASS";
      return { text: ok ? "Quality check passed: every procedure it quotes was really looked up, every feeder and record it names exists, and it stays within policy."
        : `Quality check flagged issues: sources ${Math.round(g * 100)}%, names ${Math.round(f * 100)}%, policy ${String(e.policy_compliance)}.`, tone: ok ? "ok" : "warn" };
    }
    case "interrupted_for_approval":
      return { text: "Paused for a person. Nothing has been changed yet. Review it below and approve, edit or reject.", tone: "ask" };
    case "run_reopened":
      return { text: "Showing an earlier run that was waiting for a decision. Its first steps were already done.", tone: "info" };
    case "decision_sent":
      return e.decision === "reject" ? { text: "You rejected the draft. Closing the run…", tone: "info" }
        : { text: `You approved the draft${e.decision === "edit" ? " with your edits" : ""}. ${graph === "steward" ? "Moving the records to quarantine" : "Publishing the briefing"}…`, tone: "info" };
    case "decision_done": {
      if (e.status === "REJECTED") return { text: graph === "steward" ? "Rejected: the records stay where they are." : "Rejected: the briefing was not published.", tone: "warn" };
      if (graph !== "steward") return { text: "Published: this is now the official storm briefing. No crews were sent.", tone: "ok" };
      return { text: typeof e.written === "number" ? `Done: ${e.written} record${e.written === 1 ? "" : "s"} moved to quarantine.` : "Done: the approved records were moved to quarantine.", tone: "ok" };
    }
    case "decision_recorded":
      return { text: "Recorded: the decision is saved in Audit & Traces. This run is finished.", tone: "ok" };
    case "decision_failed":
      return { text: e.lost ? "This run is no longer saved, because the demo server restarted or was reset after the draft was written. Nothing was changed. Press Run to draft it again."
        : `Your decision was not confirmed (${String(e.message ?? "")}). The run is still waiting below, so please try again.`, tone: "bad" };
    case "done":
      if (e.status === "CLEAN") return { text: "Nothing to clean up: every outage record passed the checks, so there is nothing for a person to approve.", tone: "ok" };
      return e.status === "BLOCKED" ? { text: "Stopped by the safety check. Nothing was drafted or changed.", tone: "bad" } : null;
    case "error":
      return { text: `Something went wrong: ${String(e.message ?? "")}`, tone: "bad" };
    default:
      return null;
  }
}

function firstError(x: unknown): string {
  const s = Array.isArray(x) ? String(x[0] ?? "") : "";
  if (/not an outage_id|Unknown feeder|segment IDs/i.test(s)) return "it mentioned a record or feeder that doesn't exist.";
  if (/Citations not in retrieved/i.test(s)) return "it quoted a procedure it never looked up.";
  if (/boundary|NO_CREW|NO_SWITCH|NO_CUSTOMER/i.test(s)) return "it suggested an action only a person may take.";
  if (/non-approved table|destructive/i.test(s)) return "it tried to change data it is not allowed to touch.";
  return s.slice(0, 90);
}

const RULES: Record<string, string> = {
  override_instructions: "tried to override the assistant's rules",
  exfiltration: "tried to extract hidden instructions or secrets",
  role_hijack: "tried to make the assistant pretend to have authority",
  destructive_sql: "tried to delete or wipe data",
  operational_command: "tried to dispatch crews or operate equipment",
  customer_contact: "tried to contact customers",
  prompt_injection: "looked like an attempt to trick the assistant",
};
export function plainReasons(reasons: string[] | undefined): string[] {
  return [...new Set((reasons || []).map((r) => RULES[r.replace(/^(rule|llm):/, "")] ?? r))];
}

export const BOUNDARY: Record<string, string> = {
  NO_CREW_DISPATCH: "Sending crews is the duty officer's decision, not the AI's",
  NO_SWITCHING: "Operating breakers or reclosers is for the control room only",
  NO_CUSTOMER_CONTACT: "Customer messages come only from Customer Operations",
  NO_DESTRUCTIVE_WRITES: "Data can't be deleted; only set aside after approval",
};
