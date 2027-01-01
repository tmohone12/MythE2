import Link from "next/link";

export function BuilderShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="topbar">
        <Link href="/builder" className="brand">
          MythEngine Builder
        </Link>
        <nav>
          <Link href="/builder">Files</Link>
          <Link href="/builder/types">Types</Link>
          <Link href="/builder/narrator">Narrator</Link>
          <Link href="/">World</Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
