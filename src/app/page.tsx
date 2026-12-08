import AuthGate from "@/components/AuthGate";
import FleetBrainApp from "@/components/FleetBrainApp";

export default function HomePage() {
  return (
    <AuthGate>
      <FleetBrainApp />
    </AuthGate>
  );
}
