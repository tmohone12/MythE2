import Link from "next/link";

export function PlayerShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="topbar">
        <Link href="/" className="brand">
          MythEngine
        </Link>
        <nav>
          <Link href="/">World</Link>
          <Link href="/play">Play</Link>
          <Link href="/builder" className="quiet-link">
            Builder
          </Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
