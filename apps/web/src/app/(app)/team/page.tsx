"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, MailPlus, Plus, Trash2, UserMinus, Users } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { can, ROLE_LABEL, type Role } from "@/lib/permissions";
import { fmtDate, timeAgo } from "@/lib/format";
import { useMembers, useOrgKey } from "@/lib/queries";
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs } from "@/components/ui";

const ROLES: Role[] = ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"];

export default function TeamPage() {
  const { role, user } = useAuth();
  const org = useOrgKey();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"members" | "teams" | "invitations">("members");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const members = useMembers();
  const teams = useQuery({ queryKey: ["teams", org], queryFn: () => api<{ data: any[] }>("/teams").then((r) => r.data) });
  const invites = useQuery({ queryKey: ["invitations", org], queryFn: () => api<{ data: any[] }>("/org/invitations").then((r) => r.data), enabled: can(role, "members:invite") });

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) => api(`/org/members/${userId}`, { method: "PATCH", body: { role } }),
    onSuccess: () => { toast.success("Role updated"); qc.invalidateQueries({ queryKey: ["members"] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => api(`/org/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => { toast.success("Member removed"); qc.invalidateQueries({ queryKey: ["members"] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/org/invitations/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast.success("Invitation revoked"); qc.invalidateQueries({ queryKey: ["invitations"] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const delTeam = useMutation({ mutationFn: (id: string) => api(`/teams/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["teams"] }) });

  return (
    <>
      <PageHeader title="Team" description="Organization members, teams and invitations."
        actions={<>
          {can(role, "teams:manage") && <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setTeamOpen(true)}>New team</Button>}
          {can(role, "members:invite") && <Button icon={<MailPlus className="size-4" />} onClick={() => setInviteOpen(true)}>Invite people</Button>}
        </>} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: "members", label: "Members", count: members.data?.length }, { id: "teams", label: "Teams", count: teams.data?.length },
        ...(can(role, "members:invite") ? [{ id: "invitations" as const, label: "Invitations", count: invites.data?.filter((i) => i.status === "PENDING").length }] : []),
      ]} />
      <div className="mt-4">
        {tab === "members" && (
          <Card>
            {members.error ? <ErrorState error={members.error} /> : !members.data ? <Skeleton className="m-4 h-60" /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="border-b border-base text-xs text-muted"><tr>{["Member", "Role", "Joined", "Last active", ""].map((h) => <th key={h} scope="col" className="px-5 py-2.5 text-left font-medium">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {members.data.map((m) => (
                      <tr key={m.userId}>
                        <td className="px-5 py-3"><div className="flex items-center gap-3"><Avatar name={m.name} size={32} /><div><div className="font-medium">{m.name}{m.userId === user?.id && <span className="ml-1 text-xs text-muted">(you)</span>}</div><div className="text-xs text-muted">{m.email}</div></div></div></td>
                        <td className="px-5 py-3">
                          {can(role, "members:manage") && m.userId !== user?.id ? (
                            <Select aria-label={`Role for ${m.name}`} className="h-8 w-44 text-xs" value={m.role} onChange={(e) => changeRole.mutate({ userId: m.userId, role: e.target.value as Role })}>
                              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                            </Select>
                          ) : <Badge tone={m.role === "OWNER" ? "indigo" : m.role === "AUDITOR" ? "amber" : "gray"}>{ROLE_LABEL[m.role as Role]}</Badge>}
                        </td>
                        <td className="px-5 py-3 text-muted">{fmtDate(m.joinedAt)}</td>
                        <td className="px-5 py-3 text-muted">{m.lastLoginAt ? timeAgo(m.lastLoginAt) : "Never"}</td>
                        <td className="px-5 py-3 text-right">{can(role, "members:manage") && m.userId !== user?.id && <Button size="sm" variant="ghost" icon={<UserMinus className="size-3.5" />} onClick={() => confirm(`Remove ${m.name} from the organization?`) && remove.mutate(m.userId)}>Remove</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
        {tab === "teams" && (!teams.data ? <Skeleton className="h-60" /> : teams.data.length === 0 ? <Card><EmptyState icon={<Users className="size-5" />} title="No teams yet" /></Card> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {teams.data.map((t) => <TeamCard key={t.id} team={t} canManage={can(role, "teams:manage")} onDelete={() => confirm(`Delete team ${t.name}?`) && delTeam.mutate(t.id)} />)}
          </div>
        ))}
        {tab === "invitations" && (
          <Card>
            {!invites.data ? <Skeleton className="m-4 h-40" /> : invites.data.length === 0 ? <EmptyState title="No invitations sent" /> : (
              <ul className="divide-y divide-[var(--border)]">
                {invites.data.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <div className="flex-1"><div className="font-medium">{i.email}</div><div className="text-xs text-muted">{ROLE_LABEL[i.role as Role]} · sent {timeAgo(i.createdAt)} · expires {fmtDate(i.expiresAt)}</div></div>
                    <Badge tone={i.status === "PENDING" ? "amber" : i.status === "ACCEPTED" ? "green" : "gray"}>{i.status}</Badge>
                    {i.status === "PENDING" && <Button size="sm" variant="ghost" onClick={() => revoke.mutate(i.id)}>Revoke</Button>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} canInviteOwner={role === "OWNER"} />
      <TeamModal open={teamOpen} onClose={() => setTeamOpen(false)} />
    </>
  );
}

function TeamCard({ team, canManage, onDelete }: { team: any; canManage: boolean; onDelete: () => void }) {
  const qc = useQueryClient();
  const members = useMembers();
  const [uid, setUid] = useState("");
  const add = useMutation({ mutationFn: () => api(`/teams/${team.id}/members`, { method: "POST", body: { userId: uid } }), onSuccess: () => { setUid(""); qc.invalidateQueries({ queryKey: ["teams"] }); }, onError: (e) => toast.error(errorMessage(e)) });
  const rm = useMutation({ mutationFn: (userId: string) => api(`/teams/${team.id}/members/${userId}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["teams"] }) });
  return (
    <Card title={team.name} description={team.description} action={canManage && <button onClick={onDelete} className="text-muted hover:text-rose-600" aria-label={`Delete team ${team.name}`}><Trash2 className="size-4" /></button>}>
      <ul className="space-y-2 p-4">
        {team.members.length === 0 && <li className="text-sm text-muted">No members</li>}
        {team.members.map((m: any) => (
          <li key={m.userId} className="flex items-center gap-2 text-sm"><Avatar name={m.name} size={24} /><span className="flex-1">{m.name}</span>
            {canManage && <button className="text-xs text-muted hover:text-rose-600" onClick={() => rm.mutate(m.userId)}>remove</button>}</li>
        ))}
      </ul>
      {canManage && (
        <div className="flex gap-2 border-t border-base p-3">
          <Select aria-label="Add team member" className="h-8 text-xs" value={uid} onChange={(e) => setUid(e.target.value)}>
            <option value="">Add member…</option>{members.data?.filter((m) => !team.members.some((t: any) => t.userId === m.userId)).map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          </Select>
          <Button size="sm" variant="secondary" disabled={!uid} onClick={() => add.mutate()}>Add</Button>
        </div>
      )}
    </Card>
  );
}

function InviteModal({ open, onClose, canInviteOwner }: { open: boolean; onClose: () => void; canInviteOwner: boolean }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("MEMBER");
  const [link, setLink] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => api<{ data: { inviteUrl?: string } }>("/org/invitations", { method: "POST", body: { email, role } }),
    onSuccess: (r) => { toast.success(`Invitation sent to ${email}`); setLink(r.data.inviteUrl ?? null); qc.invalidateQueries({ queryKey: ["invitations"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const close = () => { setEmail(""); setLink(null); onClose(); };
  return (
    <Modal open={open} onClose={close} title="Invite to organization"
      footer={link ? <Button onClick={close}>Done</Button> : <><Button variant="secondary" onClick={close}>Cancel</Button><Button loading={m.isPending} disabled={!/^\S+@\S+\.\S+$/.test(email)} onClick={() => m.mutate()}>Send invitation</Button></>}>
      {link ? (
        <div className="space-y-3 text-sm">
          <p>The invitation email was queued (local dev mode writes it to <code>storage/outbox</code>). You can also share this link directly:</p>
          <div className="flex gap-2"><Input readOnly value={link} aria-label="Invitation link" /><Button variant="secondary" icon={<Copy className="size-4" />} onClick={() => { navigator.clipboard.writeText(link); toast.success("Copied"); }}>Copy</Button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="Email" htmlFor="inv-email"><Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" /></Field>
          <Field label="Role" htmlFor="inv-role">
            <Select id="inv-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.filter((r) => canInviteOwner || r !== "OWNER").map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </Select>
          </Field>
        </div>
      )}
    </Modal>
  );
}

function TeamModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const m = useMutation({
    mutationFn: () => api("/teams", { method: "POST", body: { name, description: description || undefined } }),
    onSuccess: () => { toast.success("Team created"); setName(""); setDescription(""); qc.invalidateQueries({ queryKey: ["teams"] }); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal open={open} onClose={onClose} title="New team" footer={<Button loading={m.isPending} disabled={name.trim().length < 2} onClick={() => m.mutate()}>Create team</Button>}>
      <div className="space-y-4">
        <Field label="Name" htmlFor="tm-name"><Input id="tm-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description" htmlFor="tm-desc"><Input id="tm-desc" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
