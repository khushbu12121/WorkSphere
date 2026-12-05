import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";

/** Server-rendered split layout shared by login, registration and invitation pages. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-violet-700 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-2xl" />
        <Link href="/"><Logo className="text-lg [&_span]:text-white" /></Link>
        <div className="relative max-w-md">
          <p className="text-2xl font-semibold leading-snug">“We cut status meetings in half. Overdue work now chases itself.”</p>
          <p className="mt-4 text-sm text-white/70">Synthetic testimonial for the demo workspace</p>
          <div className="mt-10 grid grid-cols-3 gap-3 text-center">
            {[["5", "roles"], ["6", "workflow rules"], ["100%", "tenant-scoped"]].map(([n, l]) => (
              <div key={l} className="rounded-xl bg-white/10 p-3 backdrop-blur"><div className="text-xl font-semibold">{n}</div><div className="text-xs text-white/70">{l}</div></div>
            ))}
          </div>
        </div>
        <p className="text-xs text-white/60">© WorkSphere</p>
      </div>
      <main id="main" className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Link href="/"><Logo /></Link></div>
          {children}
        </div>
      </main>
    </div>
  );
}
