"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button, Field, Input } from "@/components/ui";

const schema = z.object({ email: z.string().email("Enter a valid email"), password: z.string().min(1, "Password is required") });
type Form = z.infer<typeof schema>;

const DEMO = [
  ["Owner", "owner@acme.test"], ["Project manager", "pm@acme.test"], ["Team member", "dev1@acme.test"], ["Auditor", "auditor@acme.test"], ["Platform admin", "admin@worksphere.test"],
] as const;

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(params.get("expired") ? "Your session expired. Please sign in again." : null);
  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<Form>({ resolver: zodResolver(schema) });

  const onSubmit = async (v: Form) => {
    setError(null);
    try {
      await login(v.email, v.password);
      router.replace(params.get("next") ?? "/dashboard");
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1 text-sm text-muted">Sign in to your WorkSphere workspace.</p>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-8 space-y-4">
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300">{error}</div>}
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register("password")} />
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
      </form>
      <div className="mt-8 rounded-xl border border-dashed border-base p-4">
        <p className="text-xs font-medium text-muted">Demo accounts (password <code>Password123!</code>)</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {DEMO.map(([label, email]) => (
            <button key={email} type="button" onClick={() => { setValue("email", email); setValue("password", "Password123!"); }}
              className="rounded-md surface-2 px-2 py-1 text-xs hover:text-brand-600">{label}</button>
          ))}
        </div>
      </div>
      <p className="mt-6 text-center text-sm text-muted">New here? <Link href="/register" className="font-medium text-brand-600 hover:underline">Create an organization</Link></p>
    </>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
