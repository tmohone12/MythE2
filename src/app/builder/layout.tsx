import { BuilderShell } from "@/components/BuilderShell";

export default function BuilderLayout({ children }: { children: React.ReactNode }) {
  return <BuilderShell>{children}</BuilderShell>;
}
