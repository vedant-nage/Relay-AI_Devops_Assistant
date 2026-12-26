import React from "react";
import Dropdown from "./Dropdown";
export function workspaceOptions(shared, selected) {
  const options = [{ value: "", label: "My workspace" }];
  if (selected && !shared.some((m) => m.owner === selected))
    options.push({ value: selected, label: "Shared workspace" });
  for (const m of shared)
    options.push({ value: m.owner, label: m.label + " · " + m.role });
  return options;
}

export default function WorkspaceMenu({ shared, value, onChange }) {
  return (
    <Dropdown
      className="workspace-menu"
      aria-label="Choose workspace"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {workspaceOptions(shared, value).map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Dropdown>
  );
}
