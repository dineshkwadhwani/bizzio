import { ModuleGate } from "@/components/layout/ModuleGate";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleGate module="finance">{children}</ModuleGate>;
}
