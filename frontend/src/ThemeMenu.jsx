import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Monitor, Moon, Sun } from "lucide-react";

const themes = [
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
  ["system", "System", Monitor],
];
export default function ThemeMenu({ theme, onTheme }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null),
    trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      className="dashboard-theme-menu"
      ref={root}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label="Color theme"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {themes.find((t) => t[0] === theme)?.[1] || "System"} <ChevronDown />
      </button>
      {open && (
        <div
          className="theme-options"
          role="group"
          aria-label="Choose color theme"
        >
          {themes.map(([value, name, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={theme === value}
              onClick={() => {
                onTheme(value);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <Icon /> {name}
              {theme === value && <Check className="theme-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
