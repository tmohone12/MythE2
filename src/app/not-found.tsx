import Link from "next/link";
import { PlayerShell } from "@/components/PlayerShell";

export default function NotFound() {
  return (
    <PlayerShell>
      <main className="page">
        <p className="kicker">Missing</p>
        <h1>Not in this world</h1>
        <p className="lede">That page is not part of the sample world.</p>
        <p className="meta">
          <Link href="/">Back to the world</Link>
        </p>
      </main>
    </PlayerShell>
  );
}
