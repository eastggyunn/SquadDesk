import { HydrationGate } from "@/components/ui/hydration-gate";
import { WorkspaceHome } from "@/components/workspace/workspace-home";

export default function WorkspaceHomePage() {
  return (
    <HydrationGate>
      <WorkspaceHome />
    </HydrationGate>
  );
}
