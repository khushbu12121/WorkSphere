export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <defs><linearGradient id="wsg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#818cf8" /><stop offset="1" stopColor="#4338ca" /></linearGradient></defs>
        <rect width="32" height="32" rx="8" fill="url(#wsg)" />
        <circle cx="16" cy="16" r="7.5" fill="none" stroke="white" strokeWidth="2.2" opacity=".95" />
        <path d="M8.5 16h15M16 8.5c2.6 2.3 2.6 12.7 0 15M16 8.5c-2.6 2.3-2.6 12.7 0 15" fill="none" stroke="white" strokeWidth="1.6" opacity=".8" />
      </svg>
      <span>WorkSphere</span>
    </span>
  );
}
