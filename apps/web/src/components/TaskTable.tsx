"use client";

import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { fmtDate, isOverdue, STATUS_LABEL } from "@/lib/format";
import type { TaskRow } from "@/lib/queries";
import { Avatar, Badge, cx, priorityTone, statusTone } from "@/components/ui";

export function TaskTable({ tasks, sort, onSort, showProject = true }: { tasks: TaskRow[]; sort?: string; onSort?: (s: string) => void; showProject?: boolean }) {
  const SortH = ({ k, children, className }: { k: string; children: string; className?: string }) => {
    const active = sort?.replace("-", "") === k;
    const desc = sort?.startsWith("-");
    return (
      <th scope="col" className={cx("px-3 py-2.5 text-left font-medium", className)} aria-sort={active ? (desc ? "descending" : "ascending") : "none"}>
        {onSort ? <button className="inline-flex items-center gap-1 hover:text-[var(--text)]" onClick={() => onSort(active && !desc ? `-${k}` : k)}>
          {children}{active && (desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
        </button> : children}
      </th>
    );
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b border-base text-xs text-muted">
          <tr>
            <th scope="col" className="w-24 px-3 py-2.5 text-left font-medium">ID</th>
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Title</th>
            {showProject && <th scope="col" className="px-3 py-2.5 text-left font-medium">Project</th>}
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Status</th>
            <SortH k="priority">Priority</SortH>
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Assignee</th>
            <SortH k="dueDate">Due</SortH>
            <SortH k="updatedAt" className="hidden xl:table-cell">Updated</SortH>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {tasks.map((t) => (
            <tr key={t.id} className="hover:bg-[var(--surface-2)]">
              <td className="px-3 py-2.5 font-mono text-[11px] text-muted">{t.projectKey}-{t.number}</td>
              <td className="max-w-[340px] px-3 py-2.5">
                <Link href={`/tasks/${t.id}`} className="font-medium hover:text-brand-600">{t.title}</Link>
                {t.labels.length > 0 && <div className="mt-1 flex gap-1">{t.labels.slice(0, 3).map((l) => <Badge key={l} tone="indigo">{l}</Badge>)}</div>}
              </td>
              {showProject && <td className="px-3 py-2.5 text-muted">{t.projectName}</td>}
              <td className="px-3 py-2.5"><Badge tone={statusTone(t.status)}>{STATUS_LABEL[t.status]}</Badge></td>
              <td className="px-3 py-2.5"><Badge tone={priorityTone(t.priority)}>{t.priority}</Badge></td>
              <td className="px-3 py-2.5"><span className="inline-flex items-center gap-2"><Avatar name={t.assigneeName} size={22} /><span className="text-muted">{t.assigneeName ?? "—"}</span></span></td>
              <td className={cx("px-3 py-2.5 whitespace-nowrap", isOverdue(t.dueDate, t.status) ? "font-medium text-rose-600" : "text-muted")}>{fmtDate(t.dueDate)}</td>
              <td className="hidden px-3 py-2.5 text-muted xl:table-cell">{fmtDate(t.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
