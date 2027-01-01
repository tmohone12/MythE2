"use client";

import Link from "next/link";
import { useState } from "react";

export function AppMenu({
  brandHref,
  brand,
  links,
}: {
  brandHref: string;
  brand: string;
  links: { href: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <header className="topbar">
      <button
        className="icon-button"
        type="button"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
      >
        <span />
        <span />
        <span />
      </button>
      <Link href={brandHref} className="brand">
        {brand}
      </Link>
      <nav className="top-links">
        {links.map((link) => (
          <Link key={link.href} href={link.href}>
            {link.label}
          </Link>
        ))}
      </nav>
      {open ? (
        <div className="menu-panel">
          {links.map((link) => (
            <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </Link>
          ))}
        </div>
      ) : null}
    </header>
  );
}
