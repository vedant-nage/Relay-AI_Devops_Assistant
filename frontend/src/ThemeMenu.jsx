import React from "react";
import Dropdown from "./Dropdown";
export default function ThemeMenu({ theme, onTheme }) {
  return (
    <Dropdown
      className="dashboard-theme-menu"
      aria-label="Color theme"
      value={theme}
      onChange={(e) => onTheme(e.target.value)}
    >
      <option value="light">Light</option>
      <option value="dark">Dark</option>
      <option value="system">System</option>
    </Dropdown>
  );
}
