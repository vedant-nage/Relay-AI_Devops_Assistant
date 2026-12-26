import React, { useLayoutEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

type Props = {
  children: React.ReactNode;
  value: string | number;
  onChange: (event: { target: { value: string } }) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
  "aria-label"?: string;
  title?: string;
};
export default function Dropdown({
  children,
  value,
  onChange,
  disabled,
  className,
  id,
  name,
  title,
  "aria-label": label,
}: Props) {
  const uid = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState("");
  const [position, setPosition] = useState({
    left: 0,
    top: 0,
    width: 200,
    maxHeight: 300,
  });
  const options = React.Children.toArray(children).filter(
    React.isValidElement,
  ) as React.ReactElement<{
    value: string | number;
    disabled?: boolean;
    children: React.ReactNode;
  }>[];
  const selected = options.find((o) => String(o.props.value) === String(value));
  const plain = (x: React.ReactNode): string =>
    React.Children.toArray(x)
      .map((v) =>
        typeof v === "string" || typeof v === "number"
          ? String(v)
          : React.isValidElement<{ children?: React.ReactNode }>(v)
            ? plain(v.props.children)
            : "",
      )
      .join("");
  const visible = options.filter((o) =>
    plain(o.props.children).toLowerCase().includes(search.toLowerCase()),
  );
  const close = (focus = false) => {
    setOpen(false);
    setSearch("");
    if (focus) trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(Math.max(r.width, 180), window.innerWidth - 16);
      const below = window.innerHeight - r.bottom - 8,
        above = r.top - 8;
      const height = Math.min(320, Math.max(80, Math.max(below, above)));
      const actual = Math.min(height, popup.current?.scrollHeight || height);
      setPosition({
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        top:
          below >= Math.min(height, actual) || below >= above
            ? r.bottom + 4
            : Math.max(8, r.top - actual - 4),
        width,
        maxHeight: height,
      });
    };
    place();
    const outside = (e: PointerEvent) => {
      if (
        !trigger.current?.contains(e.target as Node) &&
        !popup.current?.contains(e.target as Node)
      )
        close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // Focus during the commit, before the first keyboard event can reach
    // the trigger. A timer can race with immediate ArrowDown/Enter input.
    (
      popup.current?.querySelector<HTMLInputElement>("input") ||
      popup.current?.querySelector<HTMLButtonElement>(
        '[aria-pressed="true"]:not(:disabled)',
      ) ||
      popup.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")
    )?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  const choose = (next: string) => {
    if (next !== String(value)) onChange({ target: { value: next } });
    close(true);
  };
  return (
    <div className={"relay-dropdown " + (className || "")}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={trigger}
        id={id || uid}
        type="button"
        className="relay-dropdown-trigger"
        aria-label={label}
        title={title}
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={open ? uid + "-options" : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            if (open) {
              const items = Array.from(
                popup.current?.querySelectorAll<HTMLButtonElement>(
                  "button:not(:disabled)",
                ) || [],
              );
              if (items.length) {
                const current = items.findIndex(
                  (item) => item.getAttribute("aria-pressed") === "true",
                );
                items[
                  (current + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                    items.length
                ].focus();
              }
            } else setOpen(true);
          }
        }}
      >
        <span>{selected?.props.children ?? "Select an option"}</span>
        <ChevronDown aria-hidden="true" size={15} />
      </button>
      {open &&
        !disabled &&
        createPortal(
          <div
            ref={popup}
            id={uid + "-options"}
            role="group"
            aria-label={label ? label + " options" : "Available options"}
            className="relay-dropdown-popup"
            style={position}
            onBlur={(e) => {
              if (
                !e.currentTarget.contains(e.relatedTarget) &&
                e.relatedTarget !== trigger.current
              )
                close();
            }}
            onKeyDown={(e) => {
              if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key))
                return;
              if (
                e.target instanceof HTMLInputElement &&
                ["Home", "End"].includes(e.key)
              )
                return;
              e.preventDefault();
              const items = Array.from(
                popup.current?.querySelectorAll<HTMLButtonElement>(
                  "button:not(:disabled)",
                ) || [],
              );
              if (!items.length) return;
              const i = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              items[
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? items.length - 1
                    : i < 0
                      ? e.key === "ArrowDown"
                        ? 0
                        : items.length - 1
                      : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                        items.length
              ].focus();
            }}
          >
            {options.length > 7 && (
              <input
                aria-label="Search options"
                placeholder="Search…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            {visible.map((o) => (
              <button
                type="button"
                key={String(o.props.value)}
                disabled={o.props.disabled}
                aria-pressed={String(o.props.value) === String(value)}
                onClick={() => choose(String(o.props.value))}
              >
                <span>{o.props.children}</span>
                {String(o.props.value) === String(value) && (
                  <Check size={15} aria-hidden="true" />
                )}
              </button>
            ))}
            {!visible.length && (
              <span className="relay-dropdown-empty">No matching options</span>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
