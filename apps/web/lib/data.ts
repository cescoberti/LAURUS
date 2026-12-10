import { createClient } from "@/lib/supabase/server";
import { parseIndicativeVotingList, separateRequestsFromNotes } from "@laurus/parser/voting-list-docx";
import { votPayloadFromNotes } from "@/lib/annotatedVl/load";
import {
  consolidateAmendments,
  type ConsolidatedAmendment,
  type ParsedAmendment,
} from "@laurus/parser";

export interface SessionSummary {
  id: string;
  month_label: string;
  start_date: string;
  end_date: string;
  location: "BXL" | "STR";
  vote_count: number;
}

export interface ItemRow {
  id: string;
  code: string;
  title: { en?: string; it?: string };
  rapporteur: string | null;
  committee: string | null;
  /** Every responsible committee in the Parliament's order; null until a sync has filled it. */
  committees: string[] | null;
  vote_date: string | null;
  vl_status: "none" | "draft" | "final";
  am_count: number;
  documents: Array<{ type: string; language: string; source_url: string }>;
}

/**
 * Part-sessions still ahead, the one in progress included.
 *
 * LAURUS is a forward-looking tool: you open it to prepare a vote, never to
 * look up one that already happened. So what is voted drops out of the UI and
 * stays in the database — `items` and `votes` keep every past part-session, and
 * a reader that needs them only has to lift the `end_date` bound here.
 *
 * Scoped by date rather than by calendar year, so the dashboard rolls into
 * January on its own instead of emptying out every December.
 */
export async function getSessions(today: string): Promise<SessionSummary[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sessions")
    .select("id, month_label, start_date, end_date, location, vote_count")
    .gte("end_date", today)
    .order("start_date");
  return (data as SessionSummary[]) ?? [];
}

export async function getSessionItems(sessionId: string): Promise<ItemRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("items")
    .select("id, code, title, rapporteur, committee, committees, vote_date, vl_status, am_count, documents (type, language, source_url)")
    .eq("session_id", sessionId)
    .order("vote_date")
    .order("code");
  return (data as ItemRow[]) ?? [];
}

export type { ConsolidatedAmendment } from "@laurus/parser";

interface AmendmentDbRow {
  number: number;
  language: string;
  target: string | null;
  tabled_by: string | null;
  tabled_members?: string[] | null;
  tabled_group?: string | null;
  original_text: string | null;
  amended_text: string | null;
  kind: ParsedAmendment["kind"];
}

/**
 * Fetch an item's amendments and consolidate them across languages (one record
 * per amendment number, with per-language text). Returns the languages present
 * so the UI can offer a language toggle.
 */
export async function getItemAmendments(
  itemId: string,
): Promise<{ amendments: ConsolidatedAmendment[]; languages: string[] }> {
  const supabase = await createClient();
  // The author columns come with migration 0017; until it is applied the tab
  // must still show the amendments, so a refused select falls back to the old one.
  let { data, error } = (await supabase
    .from("amendments")
    .select("number, language, target, tabled_by, tabled_members, tabled_group, original_text, amended_text, kind")
    .eq("item_id", itemId)
    .order("number")) as { data: AmendmentDbRow[] | null; error: unknown };
  if (error) {
    ({ data } = (await supabase
      .from("amendments")
      .select("number, language, target, tabled_by, original_text, amended_text, kind")
      .eq("item_id", itemId)
      .order("number")) as { data: AmendmentDbRow[] | null; error: unknown });
  }

  const rows = (data as AmendmentDbRow[] | null) ?? [];
  const byLanguage: Record<string, ParsedAmendment[]> = {};
  for (const r of rows) {
    (byLanguage[r.language] ??= []).push({
      number: r.number,
      language: r.language,
      kind: r.kind,
      target: r.target ?? undefined,
      tabledBy: r.tabled_by ?? undefined,
      tabledMembers: r.tabled_members ?? undefined,
      tabledGroup: r.tabled_group ?? undefined,
      originalText: r.original_text ?? undefined,
      amendedText: r.amended_text ?? undefined,
    });
  }

  const amendments = consolidateAmendments(byLanguage);
  const languages = Object.keys(byLanguage).sort();
  return { amendments, languages };
}

export interface VotPayload {
  itemTitle?: string;
  splitVotes: Array<{ group: string; subject: string; parts: Array<{ section: string; text: string }> }>;
  separateVotes: Array<{ group: string; targets: string }>;
  rollCalls: Array<{ group: string; targets: string }>;
}

/** Vote-request data (splits with full part text, separate votes, RCVs) per language. */
export async function getItemVotRequests(itemId: string): Promise<Record<string, VotPayload>> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("vot_requests")
    .select("language, payload")
    .eq("item_id", itemId);
  const out: Record<string, VotPayload> = {};
  for (const r of (data as Array<{ language: string; payload: VotPayload }> | null) ?? []) {
    out[r.language] = r.payload;
  }
  if (Object.keys(out).length > 0) return out;

  // No VOT yet — it is published after the vote. The official list already
  // prints the split and separate requests under its table, so read them there.
  const { data: vl } = await supabase
    .from("voting_lists")
    .select("docx")
    .eq("item_id", itemId)
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!vl?.docx) return out;
  const hex = vl.docx as string;
  try {
    const parsed = await parseIndicativeVotingList(Buffer.from(hex.startsWith("\\x") ? hex.slice(2) : hex, "hex"));
    // The separates are added here, for the page only: the draft builder and
    // the verifier take votPayloadFromNotes as the split record.
    const payload = { ...votPayloadFromNotes(parsed.notes), separateVotes: separateRequestsFromNotes(parsed.notes) };
    if (payload.splitVotes.length > 0 || payload.separateVotes.length > 0) out.en = payload;
  } catch {
    // an unreadable list simply leaves the tab empty, as before
  }
  return out;
}

export async function getItemByCode(code: string): Promise<ItemRow | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("items")
    .select("id, code, title, rapporteur, committee, committees, vote_date, vl_status, am_count, documents (type, language, source_url)")
    .eq("code", code)
    .limit(1)
    .maybeSingle();
  return (data as ItemRow) ?? null;
}

export interface OfficialVlRow {
  version_label: string;
  source_url: string;
  fetched_at: string;
}

/** Latest official list per item, for a whole part-session at once. */
export async function getOfficialVlByItem(itemIds: string[]): Promise<Map<string, OfficialVlRow>> {
  const out = new Map<string, OfficialVlRow>();
  if (itemIds.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase
    .from("voting_lists")
    .select("item_id, version_label, source_url, fetched_at")
    .in("item_id", itemIds)
    .order("fetched_at", { ascending: false });
  for (const row of (data ?? []) as Array<OfficialVlRow & { item_id: string }>) {
    if (!out.has(row.item_id)) out.set(row.item_id, row);
  }
  return out;
}

/** What the signed-in member follows and works on, for the dashboard. */
export async function getViewerContext(): Promise<{
  followedItemIds: Set<string>;
  committees: string[];
  vlLanguage: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { followedItemIds: new Set(), committees: [], vlLanguage: "it" };
  const [{ data: subs }, { data: profile }] = await Promise.all([
    supabase.from("subscriptions").select("target_id").eq("user_id", user.id).eq("scope", "item"),
    supabase.from("users").select("committees, vl_language").eq("id", user.id).single(),
  ]);
  return {
    followedItemIds: new Set((subs ?? []).map((s) => s.target_id as string)),
    committees: (profile?.committees as string[] | null) ?? [],
    vlLanguage: (profile?.vl_language as string | null) ?? "it",
  };
}

/** The latest official Tabling Service list the live sync stored for an item. */
export async function getItemOfficialVl(itemId: string): Promise<OfficialVlRow | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("voting_lists")
    .select("version_label, source_url, fetched_at")
    .eq("item_id", itemId)
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as OfficialVlRow | null) ?? null;
}

export interface ItemFile {
  id: string;
  type: "report" | "amendment" | "voting_list" | "split" | "rcv";
  language: string;
  version: number;
  source_url: string;
  byte_size: number | null;
  published_at: string | null;
}

/**
 * Every file the EP published for one item — the report, the amendment
 * documents, the voting list — newest version first, so the file page can
 * offer them one by one or all at once.
 */
export async function getItemFiles(itemId: string): Promise<ItemFile[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("documents")
    .select("id, type, language, version, source_url, byte_size, published_at")
    .eq("item_id", itemId)
    .order("type")
    .order("language")
    .order("version", { ascending: false });
  return (data as ItemFile[] | null) ?? [];
}
