import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Badge, Button, EmptyState, ErrorState, Modal, Pagination, Progress } from "@/components/ui";
import { TaskTable } from "@/components/TaskTable";
import { TaskBoard } from "@/components/TaskBoard";
import type { TaskRow } from "@/lib/queries";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const task = (o: Partial<TaskRow> = {}): TaskRow => ({
  id: "t1", projectId: "p1", projectKey: "WEB", projectName: "Website", number: 7, title: "Build login", status: "TODO", priority: "HIGH", category: null,
  labels: ["frontend"], assigneeId: "u1", assigneeName: "Dana Dev", dueDate: "2000-01-01", milestoneId: null, position: 1, version: 3,
  createdAt: "2026-11-01", updatedAt: "2026-11-02", completedAt: null, subtaskCount: 2, subtaskDone: 1, commentCount: 4, ...o,
});

describe("UI primitives", () => {
  it("Button shows a spinner and is disabled while loading", () => {
    render(<Button loading>Save</Button>);
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });
  it("Empty and error states are accessible", () => {
    const retry = vi.fn();
    render(<><EmptyState title="Nothing here" /><ErrorState error={new Error("boom")} onRetry={retry} /></>);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(retry).toHaveBeenCalled();
  });
  it("Modal is a labelled dialog and closes on Escape", () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} title="New task"><input aria-label="x" /></Modal>);
    expect(screen.getByRole("dialog", { name: "New task" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
  it("Progress clamps values and exposes aria attributes", () => {
    render(<Progress value={140} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
  it("Pagination navigates and hides on a single page", () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pagination meta={{ page: 1, totalPages: 3, total: 50 }} onPage={onPage} />);
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPage).toHaveBeenCalledWith(2);
    rerender(<Pagination meta={{ page: 1, totalPages: 1, total: 3 }} onPage={onPage} />);
    expect(screen.queryByRole("navigation")).toBeNull();
  });
  it("Badge renders content", () => { render(<Badge tone="red">URGENT</Badge>); expect(screen.getByText("URGENT")).toBeInTheDocument(); });
});

describe("TaskTable", () => {
  it("renders task rows with key, overdue styling and sortable headers", () => {
    const onSort = vi.fn();
    render(<TaskTable tasks={[task()]} sort="-updatedAt" onSort={onSort} />);
    expect(screen.getByText("WEB-7")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Build login" })).toHaveAttribute("href", "/tasks/t1");
    expect(screen.getByText("Jan 1, 2000")).toHaveClass("text-rose-600");
    fireEvent.click(screen.getByRole("button", { name: /priority/i }));
    expect(onSort).toHaveBeenCalledWith("priority");
  });
});

describe("TaskBoard", () => {
  it("groups tasks into status columns with counts", () => {
    wrap(<TaskBoard canEdit tasks={[task(), task({ id: "t2", title: "Ship it", status: "DONE" })]} />);
    expect(screen.getByRole("region", { name: "To do column" })).toHaveTextContent("Build login");
    expect(screen.getByRole("region", { name: "Done column" })).toHaveTextContent("Ship it");
    expect(screen.getAllByText("1/2")).toHaveLength(2);
  });
  it("hides move controls for read-only users (auditors)", () => {
    wrap(<TaskBoard canEdit={false} tasks={[task()]} />);
    expect(screen.queryByLabelText(/Move Build login to/)).toBeNull();
  });
});
