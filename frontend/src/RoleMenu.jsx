import React, { useId } from "react";
import Dropdown from "./Dropdown";
export default function RoleMenu({ value, onChange, disabled = false }) {
  const id = useId();
  return (
    <div className="role-field">
      <label htmlFor={id}>Role</label>
      <Dropdown
        id={id}
        aria-label={"Role: " + (value === "analyst" ? "Analyst" : "Viewer")}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="viewer">Viewer</option>
        <option value="analyst">Analyst</option>
      </Dropdown>
    </div>
  );
}
