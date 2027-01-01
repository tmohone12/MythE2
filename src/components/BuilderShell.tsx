import { AppMenu } from "./AppMenu";

export function BuilderShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <AppMenu
        brandHref="/builder"
        brand="MythEngine Builder"
        links={[
          { href: "/builder", label: "Files" },
          { href: "/builder/types", label: "Types" },
          { href: "/builder/story", label: "Story look" },
          { href: "/builder/narrator", label: "Narrator" },
          { href: "/builder/story-settings", label: "Story" },
          { href: "/", label: "World" },
        ]}
      />
      {children}
    </div>
  );
}
