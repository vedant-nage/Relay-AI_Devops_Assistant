import React, { useState } from "react";
import { UserRound, Users, Container, ArrowRight, Check } from "lucide-react";
import { Button, Card } from "./public/components/ui/primitives";
export function Onboarding({
  onConnect,
  onTeam,
  onSkip,
}: {
  onConnect: () => void;
  onTeam: () => void;
  onSkip: () => void;
}) {
  const [space, setSpace] = useState<"personal" | "team">("personal");
  return (
    <div className="onboarding">
      <Card className="onboarding-card">
        <h2>Set up your workspace</h2>
        <p>
          Your Relay account has a personal workspace. Share it with other Relay
          accounts, or use a workspace shared by its owner.
        </p>
        <div className="onboarding-options">
          {(["personal", "team"] as const).map((s) => (
            <button
              className={space === s ? "selected" : ""}
              key={s}
              onClick={() => setSpace(s)}
            >
              {s === "personal" ? <UserRound /> : <Users />}
              <strong>{s === "personal" ? "Individual" : "Team"}</strong>
              <span>
                {s === "personal"
                  ? "Connect your own infrastructure."
                  : "Manage access to your personal infrastructure."}
              </span>
              {space === s && <Check size={16} />}
            </button>
          ))}
        </div>
        <div className="row wrap">
          <Button onClick={space === "personal" ? onConnect : onTeam}>
            {space === "personal" ? (
              <Container size={17} />
            ) : (
              <Users size={17} />
            )}{" "}
            {space === "personal"
              ? "Connect infrastructure"
              : "Manage team access"}
            <ArrowRight size={16} />
          </Button>
          <Button variant="outline" onClick={onSkip}>
            Skip for now
          </Button>
        </div>
      </Card>
    </div>
  );
}
