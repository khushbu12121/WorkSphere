"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, MessageSquare, ListChecks, Plus } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { fmtDate, isOverdue, STATUSES, STATUS_LABEL } from "@/lib/format";
import type { TaskRow } from "@/lib/queries";
import { Avatar, Badge, cx, priorityTone } from "@/components/ui";

const COLUMN_ACCENT: Record<string, string> = { TODO: "bg-slate-400", IN_PROGRESS: "bg-sky-500", IN_REVIEW: "bg-violet-500", BLOCKED: "bg-rose-500", DONE: "bg-emerald-500" };

/**
 * Kanban board. Moving a card sends PATCH with the card's `version`; if a teammate changed the task
 * meanwhile the API answers 409 STALE_UPDATE and we show the conflict and reload instead of overwriting.
 */
export function TaskBoard({ tasks, canEdit, onAdd }: { tasks: TaskRow[]; canEdit: boolean; onAdd?: (status: (typeof STATUSES)[number]) => void }) {
  const qc = useQueryClient();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const move = useMutation({
    mutationFn: ({ t, status }: { t: TaskRow; status: string }) => api(`/tasks/${t.id}`, { method: "PATCH", body: { version: t.version, status } }),
    onMutate: async ({ t, status }) => {
      // optimistic UI
      const keys = qc.getQueriesData<{ data: TaskRow[] }>({ queryKey: ["tasks"] });
      keys.forEach(([k, v]) => v && qc.setQueryData(k, { ...v, data: v.data.map((x) => (x.id === t.id ? { ...x, status } : x)) }));
      return { keys };
    },
    onError: (e, _v, ctx) => {
      ctx?.keys.forEach(([k, v]) => qc.setQueryData(k, v));
      if (e instanceof ApiError && e.code === "STALE_UPDATE") toast.error("Someone else updated this task", { description: "Your move was not applied. The board has been refreshed with the latest version." });
      else toast.error(errorMessage(e));
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: ["tasks"] }); qc.invalidateQueries({ queryKey: ["project"] }); },
  });

  return (
    <div className="grid auto-cols-[minmax(260px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
      {STATUSES.map((s) => {
        const col = tasks.filter((t) => t.status === s);
        return (
          <section key={s} aria-label={`${STATUS_LABEL[s]} column`}
            onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(s); } }} onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault(); setOver(null);
              const t = tasks.find((x) => x.id === dragging);
              if (t && t.status !== s) move.mutate({ t, status: s });
              setDragging(null);
            }}
            className={cx("flex min-h-[420px] flex-col rounded-xl surface-2 p-2 transition-colors", over === s && "ring-2 ring-brand-400")}>
            <header className="flex items-center justify-between px-1.5 pb-2 pt-1">
              <div className="flex items-center gap-2 text-sm font-semibold"><span className={cx("size-2 rounded-full", COLUMN_ACCENT[s])} />{STATUS_LABEL[s]}<span className="text-xs font-normal text-muted">{col.length}</span></div>
              {canEdit && onAdd && <button onClick={() => onAdd(s)} className="rounded p-1 text-muted hover:bg-[var(--surface)]" aria-label={`Add task to ${STATUS_LABEL[s]}`}><Plus className="size-4" /></button>}
            </header>
            <div className="flex flex-1 flex-col gap-2">
              {col.map((t) => (
                <article key={t.id} draggable={canEdit} onDragStart={() => setDragging(t.id)} onDragEnd={() => setDragging(null)}
                  className={cx("surface group rounded-lg p-3 shadow-sm transition", canEdit && "cursor-grab active:cursor-grabbing", dragging === t.id && "opacity-40")}>
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/tasks/${t.id}`} className="text-sm font-medium leading-snug hover:text-brand-600">{t.title}</Link>
                    <Avatar name={t.assigneeName} size={22} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] text-muted">{t.projectKey}-{t.number}</span>
                    <Badge tone={priorityTone(t.priority)}>{t.priority}</Badge>
                    {t.labels.slice(0, 2).map((l) => <Badge key={l} tone="indigo">{l}</Badge>)}
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-[11px] text-muted">
                    {t.dueDate && <span className={cx("inline-flex items-center gap-1", isOverdue(t.dueDate, t.status) && "font-medium text-rose-600")}><CalendarClock className="size-3" />{fmtDate(t.dueDate).replace(/, \d{4}/, "")}</span>}
                    {t.subtaskCount > 0 && <span className="inline-flex items-center gap-1"><ListChecks className="size-3" />{t.subtaskDone}/{t.subtaskCount}</span>}
                    {t.commentCount > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="size-3" />{t.commentCount}</span>}
                  </div>
                  {/* Keyboard / touch-accessible alternative to drag & drop */}
                  {canEdit && (
                    <label className="mt-2 hidden items-center gap-1 text-[11px] text-muted group-focus-within:flex group-hover:flex">
                      <span className="sr-only">Move {t.title} to</span>
                      <select value={t.status} onChange={(e) => move.mutate({ t, status: e.target.value })} className="rounded border border-base bg-transparent px-1 py-0.5 text-[11px]">
                        {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                      </select>
                    </label>
                  )}
                </article>
              ))}
              {col.length === 0 && <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-base py-8 text-xs text-muted">Drop tasks here</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
