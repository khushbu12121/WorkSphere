import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "WorkSphere — Projects & workflow automation", template: "%s · WorkSphere" },
  description: "Multi-tenant project management and workflow automation for modern teams.",
};
export const viewport: Viewport = { themeColor: "#4f46e5" };

// Server component: sets the theme class before paint to avoid a flash, then hands off to client providers.
const themeScript = `try{var t=localStorage.getItem('ws.theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-brand-600 focus:px-3 focus:py-2 focus:text-white">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
