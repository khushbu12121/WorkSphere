"use client";

import Link from "next/link";
import { describeActivity, fmtDateTime } from "@/lib/format";
import type { Activity } from "@/lib/queries";
import { Avatar, EmptyState } from "@/components/ui";

export function ActivityFeed({ items, showTaskLinks }: { items: Activity[]; showTaskLinks?: boolean }) {
  if (!items.length) return <EmptyState title="No activity yet" />;
  return (
    <ol className="relative space-y-4 border-l border-base pl-5">
      {items.map((a) => (
        <li key={a.id} className="relative">
          <span className="absolute -left-[31px] top-0"><Avatar name={a.actorName ?? "System"} size={22} /></span>
          <p className="text-sm"><span className="font-medium">{a.actorName ?? "System"}</span> <span className="text-muted">{describeActivity(a.type, a.payload)}</span>
            {showTaskLinks && a.taskId && <Link href={`/tasks/${a.taskId}`} className="ml-1 text-xs text-brand-600 hover:underline">open task</Link>}
          </p>
          <time className="text-[11px] text-muted" dateTime={a.createdAt}>{fmtDateTime(a.createdAt)}</time>
        </li>
      ))}
    </ol>
  );
}
