import Link from "next/link";
import { PlayerShell } from "./PlayerShell";

export function MissingWorld({ builder = false }: { builder?: boolean }) {
  const body = (
    <main className="page">
      <p className="kicker">Missing</p>
      <h1>Not in this world</h1>
      <p className="lede">That page is not part of this world.</p>
      <p className="meta">
        <Link href={builder ? "/builder" : "/"}>Back to the world</Link>
      </p>
    </main>
  );
  return builder ? body : <PlayerShell>{body}</PlayerShell>;
}
