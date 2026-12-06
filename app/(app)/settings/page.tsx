import { HydrationGate } from "@/components/ui/hydration-gate";
import { ProjectSettingsView } from "@/components/workspace/project-settings-view";

export default function ProjectSettingsPage() {
  return (
    <HydrationGate>
      <ProjectSettingsView />
    </HydrationGate>
  );
}
