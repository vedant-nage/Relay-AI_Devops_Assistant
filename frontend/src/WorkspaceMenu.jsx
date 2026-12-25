import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, UserRound, Users } from "lucide-react";

export function workspaceOptions(shared, selected) {
  const options = [{ value: "", label: "My workspace" }];
  if (selected && !shared.some((m) => m.owner === selected))
    options.push({ value: selected, label: "Shared workspace" });
  for (const m of shared)
    options.push({ value: m.owner, label: m.label + " · " + m.role });
  return options;
}

export default function WorkspaceMenu({ shared, value, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null),
    trigger = useRef(null);
  const options = workspaceOptions(shared, value);
  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div
      className="workspace-menu"
      ref={root}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (!open) {
            setOpen(true);
            return;
          }
          const buttons = Array.from(
            root.current.querySelectorAll(".workspace-options button"),
          );
          if (!buttons.length) return;
          const idx = buttons.indexOf(document.activeElement);
          buttons[
            idx === -1
              ? e.key === "ArrowDown"
                ? 0
                : buttons.length - 1
              : (idx + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                buttons.length
          ].focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="workspace-trigger"
        aria-label="Choose workspace"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          {options.find((o) => o.value === value)?.label || "My workspace"}
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div
          className="workspace-options"
          role="group"
          aria-label="Available workspaces"
        >
          {options.map((o) => {
            const Icon = o.value ? Users : UserRound;
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={o.value === value}
                onClick={() => {
                  close();
                  if (o.value !== value) onChange(o.value);
                }}
              >
                <Icon />
                <span>{o.label}</span>
                {o.value === value && <Check className="workspace-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
