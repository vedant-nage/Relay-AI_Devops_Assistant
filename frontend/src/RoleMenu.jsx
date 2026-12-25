import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

const roles = [
  { value: "viewer", label: "Viewer" },
  { value: "analyst", label: "Analyst" },
];

export default function RoleMenu({ value, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef(null);
  const trigger = useRef(null);
  const selected = roles.find((role) => role.value === value);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector('[aria-pressed="true"]')?.focus();
    const outside = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="role-field">
      <label htmlFor={id}>Role</label>
      <div
        className="role-menu"
        ref={root}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            close();
          }
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          if (!open) {
            setOpen(true);
            return;
          }
          const items = Array.from(
            root.current.querySelectorAll(".role-options button"),
          );
          if (!items.length) return;
          const index = items.indexOf(document.activeElement);
          const next =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? items.length - 1
                : (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                  items.length;
          items[next].focus();
        }}
      >
        <button
          id={id}
          ref={trigger}
          type="button"
          className="role-trigger"
          aria-label={"Role: " + (selected?.label || "Choose role")}
          aria-expanded={open}
          aria-controls={open ? id + "-options" : undefined}
          disabled={disabled}
          onClick={() => setOpen(!open)}
        >
          {selected?.label || "Choose role"}
          <ChevronDown aria-hidden="true" />
        </button>
        {open && !disabled && (
          <div
            id={id + "-options"}
            className="role-options"
            role="group"
            aria-label="Available roles"
          >
            {roles.map((role) => (
              <button
                key={role.value}
                type="button"
                aria-pressed={value === role.value}
                onClick={() => {
                  onChange(role.value);
                  close();
                }}
              >
                {role.label}
                {value === role.value && <Check aria-hidden="true" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
