"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ROLE_LABEL, type Role } from "@/lib/permissions";
import { Button, ErrorState, Field, Input, Skeleton } from "@/components/ui";

const schema = z.object({ name: z.string().optional(), password: z.string().min(8, "At least 8 characters") });

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { completeLogin } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["invite", token], queryFn: () => api<{ data: { email: string; role: Role; organizationName: string; accountExists: boolean } }>(`/auth/invitations/${token}`), retry: false });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.error) return <ErrorState error={q.error} />;
  const inv = q.data!.data;

  const onSubmit = async (v: z.infer<typeof schema>) => {
    setError(null);
    if (!inv.accountExists && (!v.name || v.name.trim().length < 2)) return setError("Please enter your name");
    try {
      const r = await api<{ data: { accessToken: string; orgId: string } }>("/auth/accept-invite", { method: "POST", body: { token, password: v.password, name: inv.accountExists ? undefined : v.name } });
      await completeLogin(r.data.accessToken, r.data.orgId);
      router.replace("/dashboard");
    } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Join {inv.organizationName}</h1>
      <p className="mt-1 text-sm text-muted">You’ve been invited as <strong>{ROLE_LABEL[inv.role]}</strong> ({inv.email}).</p>
      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" noValidate>
        {error && <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950">{error}</div>}
        {!inv.accountExists && <Field label="Full name" htmlFor="name"><Input id="name" {...register("name")} /></Field>}
        <Field label={inv.accountExists ? "Your existing password" : "Choose a password"} htmlFor="pw" error={errors.password?.message}>
          <Input id="pw" type="password" aria-invalid={!!errors.password} {...register("password")} />
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>Accept invitation</Button>
      </form>
    </>
  );
}
