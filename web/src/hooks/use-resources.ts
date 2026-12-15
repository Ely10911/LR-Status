import { useCallback, useEffect, useRef, useState } from "react";

import { pushNotification } from "@/lib/notification";
import { supabase, withNetworkRetry } from "@/lib/supabase";
import {
  CHECKLIST_ITEMS,
  SEED_RESOURCES,
  STATUS_CONFIG,
  createEmptyChecklist,
  type AdditionalAuthor,
  type ChecklistItem,
  type ChecklistItemKey,
  type LearningResource,
  type LRStatus,
  type ResourceType,
  type StatusEvent,
} from "@/lib/lr";

export interface NewResourceInput {
  title: string;
  resourceType: ResourceType;
  learningArea: string;
  gradeLevel: string;
  quarter: string;
  week: string;
  developer: string;
  position: string;
  additionalAuthors?: AdditionalAuthor[];
  submittedByEmail?: string;
  division: string;
  school: string;
  subOffice: string;
  /** Short description of the resource content. */
  description?: string;
  /** Learning competency the resource addresses. */
  learningCompetency?: string;
  /** MELC reference (optional). */
  melc?: string;
  /** Number of pages, for print materials (optional). */
  numberOfPages?: string;
  /** Playback duration, for video lessons (optional). */
  duration?: string;
  /** Link to the learning resource file. */
  resourceLink?: string;
  /** Link to the supporting documents. */
  supportingDocsLink?: string;
}

export interface EditResourceInput {
  title: string;
  code: string;
  resourceType: ResourceType;
  learningArea: string;
  gradeLevel: string;
  quarter: string;
  week: string;
  developer: string;
  position: string;
  additionalAuthors?: AdditionalAuthor[];
  school: string;
  subOffice: string;
  description?: string;
  learningCompetency?: string;
  melc?: string;
  numberOfPages?: string;
  duration?: string;
  resourceLink?: string;
  supportingDocsLink?: string;
}

/** Row shape from the Supabase learning_resources table. */
interface ResourceRow {
  id: string;
  code: string;
  title: string;
  resource_type: string;
  learning_area: string;
  grade_level: string;
  quarter: string;
  week: string | null;
  developer: string;
  position: string | null;
  additional_authors: AdditionalAuthor[] | null;
  submitted_by_email: string | null;
  division: string;
  school: string;
  sub_office: string;
  date_submitted: string;
  status: string;
  checking_items: ChecklistItem[] | null;
  lr_description: string | null;
  learning_competency: string | null;
  melc: string | null;
  number_of_pages: string | null;
  duration: string | null;
  resource_link: string | null;
  supporting_documents_link: string | null;
}

interface HistoryRow {
  id: string;
  resource_id: string;
  status: string;
  date: string;
  remarks: string;
  checking_items: ChecklistItem[] | null;
}

function mapRowToResource(row: ResourceRow, history: HistoryRow[]): LearningResource {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    resourceType: row.resource_type as ResourceType,
    learningArea: row.learning_area,
    gradeLevel: row.grade_level,
    quarter: row.quarter,
    week: row.week ?? "",
    developer: row.developer,
    position: row.position ?? "",
    additionalAuthors: Array.isArray(row.additional_authors) ? row.additional_authors : [],
    submittedByEmail: row.submitted_by_email ?? undefined,
    division: row.division,
    school: row.school,
    subOffice: row.sub_office,
    dateSubmitted: row.date_submitted,
    status: row.status as LRStatus,
    checklistItems: normalizeChecklist(row.checking_items),
    description: row.lr_description ?? undefined,
    learningCompetency: row.learning_competency ?? undefined,
    melc: row.melc ?? undefined,
    numberOfPages: row.number_of_pages ?? undefined,
    duration: row.duration ?? undefined,
    resourceLink: row.resource_link ?? undefined,
    supportingDocsLink: row.supporting_documents_link ?? undefined,
    history: history.map((h): StatusEvent => ({
      status: h.status as LRStatus,
      date: h.date,
      remarks: h.remarks,
      checklistItems: h.checking_items ?? null,
    })),
  };
}

/**
 * Submission-detail columns added by
 * backend/migrations/add-submission-details.sql. Inserts and updates are
 * retried without them when the migration has not been applied yet, so a
 * pending migration never blocks a submission.
 */
const DETAIL_COLUMNS = [
  "lr_description",
  "learning_competency",
  "melc",
  "number_of_pages",
  "duration",
  "resource_link",
  "supporting_documents_link",
] as const;

function stripDetailColumns(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const copy = { ...payload };
  for (const key of DETAIL_COLUMNS) delete copy[key];
  return copy;
}

/** Insert a resource row, falling back when the detail columns are missing. */
async function insertResourceRow(payload: Record<string, unknown>) {
  const { data, error } = await supabase
    .from("learning_resources")
    .insert(payload)
    .select()
    .single();
  if (!error) return { data, error: null };
  console.error(
    "Resource insert failed, retrying without submission-detail columns",
    error,
  );
  const retry = await supabase
    .from("learning_resources")
    .insert(stripDetailColumns(payload))
    .select()
    .single();
  return retry;
}

/** Update a resource row, falling back when the detail columns are missing. */
async function updateResourceRow(id: string, payload: Record<string, unknown>) {
  const { error } = await supabase
    .from("learning_resources")
    .update(payload)
    .eq("id", id);
  if (!error) return;
  console.error(
    "Resource update failed, retrying without submission-detail columns",
    error,
  );
  await supabase
    .from("learning_resources")
    .update(stripDetailColumns(payload))
    .eq("id", id);
}

/** Ensure checklist items have all keys and correct labels. */
function normalizeChecklist(items: ChecklistItem[] | null): ChecklistItem[] {
  if (!items || !Array.isArray(items) || items.length === 0) {
    return createEmptyChecklist();
  }
  return CHECKLIST_ITEMS.map((template) => {
    const found = items.find((i) => i.key === template.key);
    return {
      key: template.key,
      label: template.label,
      checked: found?.checked ?? false,
      date: found?.date ?? null,
    };
  });
}

/** Seed the database with initial resources if the table is empty. */
async function seedIfEmpty(): Promise<void> {
  const { count, error } = await withNetworkRetry(() =>
    supabase.from("learning_resources").select("*", { count: "exact", head: true }),
  );
  // Never seed on a failed count — a network error must not duplicate data.
  if (error) {
    console.error("Skipping seed: failed to count learning_resources", error);
    return;
  }
  if (count && count > 0) return;

  for (const resource of SEED_RESOURCES) {
    const { data: row } = await supabase
      .from("learning_resources")
      .insert({
        id: resource.id.startsWith("seed-") ? undefined : resource.id,
        code: resource.code,
        title: resource.title,
        resource_type: resource.resourceType,
        learning_area: resource.learningArea,
        grade_level: resource.gradeLevel,
        quarter: resource.quarter,
        week: resource.week,
        developer: resource.developer,
        position: resource.position,
        additional_authors: [],
        division: resource.division,
        school: resource.school,
        sub_office: resource.subOffice,
        date_submitted: resource.dateSubmitted,
        status: resource.status,
        checking_items: resource.checklistItems,
      })
      .select()
      .single();
    if (row) {
      await supabase.from("resource_history").insert(
        resource.history.map((h) => ({
          resource_id: row.id,
          status: h.status,
          date: h.date,
          remarks: h.remarks,
          checking_items: h.checklistItems ?? null,
        })),
      );
    }
  }
}

/**
 * Fetch every row of a table, paging through PostgREST's default 1000-row
 * response limit so recent entries are never silently dropped.
 */
async function fetchAllRows<T>(
  table: string,
  orderColumn: string,
  ascending: boolean,
): Promise<T[]> {
  const PAGE = 1000;
  const all: T[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await withNetworkRetry(() =>
      supabase
        .from(table)
        .select("*")
        .order(orderColumn, { ascending })
        .range(from, from + PAGE - 1),
    );
    if (error) {
      console.error(`Failed to fetch ${table} from Supabase`, error);
      break;
    }
    all.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

/** Fetch all resources with their history from Supabase. */
async function fetchResources(): Promise<LearningResource[]> {
  const rows = await fetchAllRows<ResourceRow>(
    "learning_resources",
    "date_submitted",
    false,
  );
  if (rows.length === 0) return [];

  const histRows = await fetchAllRows<HistoryRow>("resource_history", "date", true);
  const historyByResource = new Map<string, HistoryRow[]>();
  for (const h of histRows) {
    const list = historyByResource.get(h.resource_id) ?? [];
    list.push(h);
    historyByResource.set(h.resource_id, list);
  }

  return rows.map((row) => mapRowToResource(row, historyByResource.get(row.id) ?? []));
}

/**
 * Insert a history row, retrying once. The status timeline must never silently
 * miss an entry — a failed insert made statuses appear to "go back" after the
 * next refresh.
 */
async function insertHistoryRetry(
  entry: {
    resource_id: string;
    status: string;
    date: string;
    remarks: string;
    checking_items?: ChecklistItem[] | null;
  },
): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { error } = await supabase.from("resource_history").insert(entry);
    if (!error) return;
    console.error(
      `Failed to save status history (attempt ${attempt}/2) for ${entry.resource_id}`,
      error,
    );
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1200));
  }
}

/**
 * Run a mutation's DB writes with background refreshes paused, then reconcile
 * local state with the database once every write has landed. A poll response
 * read mid-write would otherwise replace the optimistic status with stale
 * data (status "goes back", then proceeds on the next refresh).
 */
function withMutation(
  mutating: { current: boolean },
  dataEpoch: { current: number },
  setResources: (data: LearningResource[]) => void,
  fn: () => Promise<void>,
): void {
  mutating.current = true;
  fn()
    .catch((e) => console.error("Mutation failed", e))
    .finally(() => {
      mutating.current = false;
      // Invalidate any fetch already in flight when the write landed —
      // applying it would visually revert the change the user just made.
      dataEpoch.current++;
      const epoch = dataEpoch.current;
      void fetchResources().then((data) => {
        // Skip if the user mutated again while this reconcile was fetching.
        if (mutating.current || epoch !== dataEpoch.current) return;
        setResources(data);
      });
    });
}

/**
 * Supabase-backed store for tracked learning resources.
 * Data is fetched from the database on mount and synced on every mutation.
 */
export function useResources() {
  const [resources, setResources] = useState<LearningResource[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Mirror of resources for lookups inside event callbacks.
  const resourcesRef = useRef<LearningResource[]>([]);
  useEffect(() => {
    resourcesRef.current = resources;
  }, [resources]);

  // While one of this client's own writes is still in flight, background
  // refreshes are paused: a poll response read mid-write would replace the
  // optimistic status with stale data (status "goes back", then proceeds).
  const mutating = useRef(false);
  // dataEpoch discards refreshes that started before a mutation but finish
  // after it (e.g. a poll that was mid-flight when the user clicked).
  const dataEpoch = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await seedIfEmpty();
      const data = await fetchResources();
      if (!cancelled) {
        setResources(data);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Re-fetch every resource from Supabase. Used to pick up changes made by
   * other users (e.g. writer remarks) without a full page reload.
   */
  const refresh = useCallback(async () => {
    if (mutating.current) return;
    const epoch = ++dataEpoch.current;
    const data = await fetchResources();
    // Drop the result if a mutation (or a newer refresh) happened meanwhile.
    if (mutating.current || epoch !== dataEpoch.current) return;
    setResources(data);
  }, []);

  // Realtime sync: when any other device adds/changes an LR or a history
  // entry (remarks, checklist ticks), re-fetch so the tables and the detail
  // sheet always show the latest state. Bursts from one mutation are
  // coalesced with a short debounce. A 20s polling interval backs this up
  // in case realtime replication is unavailable.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 300);
    };
    const channel = supabase
      .channel("learning-resources:sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "learning_resources" },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "resource_history" },
        scheduleRefresh,
      )
      .subscribe();
    const poll = setInterval(() => void refresh(), 20_000);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  const addResource = useCallback((input: NewResourceInput): LearningResource => {
    const now = new Date().toISOString();
    const serial = Date.now().toString().slice(-4);
    const created: LearningResource = {
      ...input,
      additionalAuthors: input.additionalAuthors ?? [],
      id: crypto.randomUUID(),
      code: `LR-${new Date().getFullYear()}-${serial}`,
      dateSubmitted: now,
      status: "submitted",
      checklistItems: createEmptyChecklist(),
      history: [
        {
          status: "submitted",
          date: now,
          remarks: "Submission received and logged in the tracker.",
        },
      ],
    };
    setResources((prev) => [created, ...prev]);

    // Sync to Supabase
    (async () => {
      const { data: row } = await supabase
        .from("learning_resources")
        .insert({
          id: created.id,
          code: created.code,
          title: created.title,
          resource_type: created.resourceType,
          learning_area: created.learningArea,
          grade_level: created.gradeLevel,
          quarter: created.quarter,
          week: created.week,
          developer: created.developer,
          position: created.position,
          additional_authors: created.additionalAuthors,
          submitted_by_email: created.submittedByEmail ?? null,
          division: created.division,
          school: created.school,
          sub_office: created.subOffice,
          date_submitted: created.dateSubmitted,
          status: created.status,
          checking_items: created.checklistItems,
          lr_description: created.description ?? null,
          learning_competency: created.learningCompetency ?? null,
          melc: created.melc ?? null,
          number_of_pages: created.numberOfPages ?? null,
          duration: created.duration ?? null,
          resource_link: created.resourceLink ?? null,
          supporting_documents_link: created.supportingDocsLink ?? null,
        })
        .select()
        .single();
      if (row) {
        await supabase.from("resource_history").insert({
          resource_id: created.id,
          status: "submitted",
          date: now,
          remarks: "Submission received and logged in the tracker.",
        });
      }

      // Notify the admin that a viewer submitted a new LR.
      if (created.submittedByEmail) {
        await pushNotification({
          audience: "admin",
          type: "new-submission",
          title: created.title,
          message: `New learning resource submitted by ${created.developer} (${created.school}).`,
          resourceId: created.id,
          resourceCode: created.code,
          resourceStatus: created.status,
        });
      }
    })();
    return created;
  }, []);

  const updateStatus = useCallback(
    (id: string, status: LRStatus, remarks: string) => {
      const now = new Date().toISOString();
      setResources((prev) =>
        prev.map((resource) => {
          if (resource.id !== id) return resource;
          const event: StatusEvent = {
            status,
            date: now,
            remarks: remarks.trim() || "Status updated.",
            checklistItems:
              status === "for-checking" ? resource.checklistItems : null,
          };
          return {
            ...resource,
            status,
            history: [...resource.history, event],
          };
        }),
      );

      // Sync to Supabase
      withMutation(mutating, dataEpoch, setResources, async () => {
        const { error: updErr } = await supabase
          .from("learning_resources")
          .update({
            status,
            updated_at: now,
          })
          .eq("id", id);
        if (updErr) {
          console.error("Failed to update resource status in Supabase", updErr);
        }
        await insertHistoryRetry({
          resource_id: id,
          status,
          date: now,
          remarks: remarks.trim() || "Status updated.",
        });

        // Notify the submitting viewer that their LR status changed.
        const target = resourcesRef.current.find((r) => r.id === id);
        if (target?.submittedByEmail) {
          await pushNotification({
            audience: "viewer",
            targetEmail: target.submittedByEmail,
            type: "status-change",
            title: target.title,
            message: `Status of your submitted LR "${target.title}" (${target.code}) is now ${STATUS_CONFIG[status].label}.${remarks.trim() ? ` Remarks: ${remarks.trim()}` : ""}`,
            resourceId: id,
            resourceCode: target.code,
            resourceStatus: status,
          });
        }
      });
    },
    [],
  );

  const toggleChecklistItem = useCallback(
    (id: string, itemKey: ChecklistItemKey) => {
      const now = new Date().toISOString();
      // Compute the new checklist from the state the user sees, so rapid
      // clicks can't be overwritten by a database re-read racing the writes.
      const base = resourcesRef.current.find((r) => r.id === id);
      if (!base) return;
      const updatedItems = normalizeChecklist(base.checklistItems).map((item) =>
        item.key === itemKey
          ? { ...item, checked: !item.checked, date: !item.checked ? now : null }
          : item,
      );
      const label = CHECKLIST_ITEMS.find((i) => i.key === itemKey)?.label;
      const isChecked = updatedItems.find((i) => i.key === itemKey)?.checked;

      setResources((prev) =>
        prev.map((resource) => {
          if (resource.id !== id) return resource;
          const event: StatusEvent = {
            status: "for-checking",
            date: now,
            remarks: `Checklist item "${label}" ${isChecked ? "completed" : "unchecked"}.`,
            checklistItems: updatedItems,
          };
          return {
            ...resource,
            checklistItems: updatedItems,
            history: [...resource.history, event],
          };
        }),
      );

      // Sync to Supabase — write the checklist the user actually sees
      // (computed from local state, not a re-read that can race writes).
      withMutation(mutating, dataEpoch, setResources, async () => {
        const { error } = await supabase
          .from("learning_resources")
          .update({
            checking_items: updatedItems,
            updated_at: now,
          })
          .eq("id", id);
        if (error) console.error("Failed to save checklist in Supabase", error);
        await insertHistoryRetry({
          resource_id: id,
          status: "for-checking",
          date: now,
          remarks: `Checklist item "${label}" ${isChecked ? "completed" : "unchecked"}.`,
          checking_items: updatedItems,
        });
      });
    },
    [],
  );

  const editResource = useCallback((id: string, input: EditResourceInput) => {
    const now = new Date().toISOString();
    setResources((prev) =>
      prev.map((resource) =>
        resource.id === id
          ? {
              ...resource,
              title: input.title,
              code: input.code,
              resourceType: input.resourceType,
              learningArea: input.learningArea,
              gradeLevel: input.gradeLevel,
              quarter: input.quarter,
              week: input.week,
              developer: input.developer,
              position: input.position,
              description: input.description,
              learningCompetency: input.learningCompetency,
              melc: input.melc,
              numberOfPages: input.numberOfPages,
              duration: input.duration,
              resourceLink: input.resourceLink,
              supportingDocsLink: input.supportingDocsLink,
              school: input.school,
              subOffice: input.subOffice,
            }
          : resource,
      ),
    );

    // Sync to Supabase
    (async () => {
      await updateResourceRow(id, {
          title: input.title,
          code: input.code,
          resource_type: input.resourceType,
          learning_area: input.learningArea,
          grade_level: input.gradeLevel,
          quarter: input.quarter,
          week: input.week,
          developer: input.developer,
          position: input.position,
          additional_authors: input.additionalAuthors ?? [],
          school: input.school,
          sub_office: input.subOffice,
          lr_description: input.description ?? null,
          learning_competency: input.learningCompetency ?? null,
          melc: input.melc ?? null,
          number_of_pages: input.numberOfPages ?? null,
          duration: input.duration ?? null,
          resource_link: input.resourceLink ?? null,
          supporting_documents_link: input.supportingDocsLink ?? null,
          updated_at: now,
      });
    })();
  }, []);

  /**
   * Viewer resubmission of a disapproved resource: applies the edited
   * details, moves the LR back to "submitted", and notifies the admin.
   */
  const resubmitResource = useCallback((id: string, input: EditResourceInput) => {
    const now = new Date().toISOString();
    const remarks = "Resubmitted for quality assurance after revision.";
    setResources((prev) =>
      prev.map((resource) =>
        resource.id === id
          ? {
              ...resource,
              title: input.title,
              resourceType: input.resourceType,
              learningArea: input.learningArea,
              gradeLevel: input.gradeLevel,
              quarter: input.quarter,
              week: input.week,
              developer: input.developer,
              position: input.position,
              additionalAuthors: input.additionalAuthors ?? resource.additionalAuthors,
              description: input.description,
              learningCompetency: input.learningCompetency,
              melc: input.melc,
              numberOfPages: input.numberOfPages,
              duration: input.duration,
              resourceLink: input.resourceLink,
              supportingDocsLink: input.supportingDocsLink,
              school: input.school,
              subOffice: input.subOffice,
              status: "submitted" as const,
              // Resubmission starts a fresh QA checklist round.
              checklistItems: createEmptyChecklist(),
              history: [
                ...resource.history,
                { status: "submitted" as const, date: now, remarks },
              ],
            }
          : resource,
      ),
    );

    // Sync to Supabase
    withMutation(mutating, dataEpoch, setResources, async () => {
      await updateResourceRow(id, {
        title: input.title,
        resource_type: input.resourceType,
        learning_area: input.learningArea,
        grade_level: input.gradeLevel,
        quarter: input.quarter,
        week: input.week,
        developer: input.developer,
        position: input.position,
        additional_authors: input.additionalAuthors ?? [],
        school: input.school,
        sub_office: input.subOffice,
        lr_description: input.description ?? null,
        learning_competency: input.learningCompetency ?? null,
        melc: input.melc ?? null,
        number_of_pages: input.numberOfPages ?? null,
        duration: input.duration ?? null,
        resource_link: input.resourceLink ?? null,
        supporting_documents_link: input.supportingDocsLink ?? null,
        status: "submitted",
        checking_items: createEmptyChecklist(),
        updated_at: now,
      });
      await insertHistoryRetry({
        resource_id: id,
        status: "submitted",
        date: now,
        remarks,
      });

      // Notify the admin of the resubmission.
      const target = resourcesRef.current.find((r) => r.id === id);
      if (target) {
        await pushNotification({
          audience: "admin",
          type: "new-submission",
          title: target.title,
          message: `Learning resource "${target.title}" (${target.code}) was resubmitted by ${input.developer} (${input.school}) after revision.`,
          resourceId: id,
          resourceCode: target.code,
          resourceStatus: "submitted",
        });
      }
    });
  }, []);

  /**
   * Writer-side remark on their submitted LR: appends a history entry without
   * changing the LR status (used to flag updates, e.g. uploaded required
   * documents), and notifies the admin.
   */
  const addWriterRemark = useCallback((id: string, remark: string, writerName: string) => {
    const text = remark.trim();
    if (!text) return;
    const now = new Date().toISOString();
    const remarks = `Writer remark: ${text}`;
    const target = resourcesRef.current.find((r) => r.id === id);

    setResources((prev) =>
      prev.map((resource) =>
        resource.id === id
          ? {
              ...resource,
              history: [
                ...resource.history,
                { status: resource.status, date: now, remarks },
              ],
            }
          : resource,
      ),
    );

    // Sync to Supabase and notify the admin.
    withMutation(mutating, dataEpoch, setResources, async () => {
      await insertHistoryRetry({
        resource_id: id,
        status: target?.status ?? "submitted",
        date: now,
        remarks,
      });
      if (target) {
        await pushNotification({
          audience: "admin",
          type: "writer-remark",
          title: target.title,
          message: `${writerName} posted an update on "${target.title}" (${target.code}): ${text}`,
          resourceId: id,
          resourceCode: target.code,
          resourceStatus: target.status,
        });
      }
    });
  }, []);

  /**
   * Admin-side remark on any LR at any time, without changing its status
   * (e.g. notes to the writer). Appends a history entry and notifies the
   * submitting viewer when the LR has a submitter email.
   */
  const addAdminRemark = useCallback((id: string, remark: string, adminName: string) => {
    const text = remark.trim();
    if (!text) return;
    const now = new Date().toISOString();
    const remarks = `Admin remark: ${text}`;
    const target = resourcesRef.current.find((r) => r.id === id);

    setResources((prev) =>
      prev.map((resource) =>
        resource.id === id
          ? {
              ...resource,
              history: [
                ...resource.history,
                { status: resource.status, date: now, remarks },
              ],
            }
          : resource,
      ),
    );

    // Sync to Supabase and notify the submitting viewer.
    withMutation(mutating, dataEpoch, setResources, async () => {
      await insertHistoryRetry({
        resource_id: id,
        status: target?.status ?? "submitted",
        date: now,
        remarks,
      });
      if (target?.submittedByEmail) {
        await pushNotification({
          audience: "viewer",
          targetEmail: target.submittedByEmail,
          type: "admin-remark",
          title: target.title,
          message: `${adminName} posted a remark on your submitted LR "${target.title}" (${target.code}): ${text}`,
          resourceId: id,
          resourceCode: target.code,
          resourceStatus: target.status,
        });
      }
    });
  }, []);

  const removeResource = useCallback((id: string) => {
    setResources((prev) => prev.filter((resource) => resource.id !== id));

    // Sync to Supabase (history cascades on delete)
    withMutation(mutating, dataEpoch, setResources, async () => {
      const { error } = await supabase.from("learning_resources").delete().eq("id", id);
      if (error) console.error("Failed to delete resource from Supabase", error);
    });
  }, []);

  return {
    resources,
    addResource,
    updateStatus,
    toggleChecklistItem,
    editResource,
    resubmitResource,
    addWriterRemark,
    addAdminRemark,
    removeResource,
    refresh,
    loading,
  };
}
