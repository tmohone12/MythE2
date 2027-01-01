import { AppMenu } from "./AppMenu";

export function PlayerShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <AppMenu
        brandHref="/"
        brand="MythEngine"
        links={[
          { href: "/", label: "World" },
          { href: "/play", label: "Stories" },
          { href: "/builder", label: "Builder" },
          { href: "/builder/story", label: "Look" },
        ]}
      />
      {children}
    </div>
  );
}
