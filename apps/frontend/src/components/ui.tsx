import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes } from "react";
import { ratingEvidence, ratingScoreValue } from "@hr/contracts";

declare global {
  interface Window {
    Alabuga?: {
      VERSION: string;
      initComponents: (root: HTMLElement) => () => void;
    };
  }
}
export function Framework({ children, className = "app" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cleanup = window.Alabuga?.initComponents(ref.current!);
    return () => cleanup?.();
  }, []);
  return (
    <div className={`af ${className}`} ref={ref}>
      {children}
    </div>
  );
}
export function FrameworkSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const root = useRef<HTMLSpanElement>(null);
  // Each select owns its enhancement so it also works after screen changes.
  // Restore the native DOM before React removes this component.
  useLayoutEffect(() => window.Alabuga?.initComponents(root.current!), []);
  return <span ref={root} className="framework-select"><select {...props} className={`af-select ${props.className || ""}`} /></span>;
}

export function RequiredMark() {
  return <span className="af-required" aria-hidden="true"> *</span>;
}
export function Button({
  children,
  secondary = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`af-btn ${secondary ? "af-btn--secondary" : ""} ${props.className || ""}`}
    >
      {children}
    </button>
  );
}
export function InfoHint({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const pinned = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const cancelHide = () => clearTimeout(timer.current);
  const hide = () => {
    cancelHide();
    if (popup.current?.matches(":popover-open")) popup.current.hidePopover();
  };
  const show = () => {
    cancelHide();
    const tip = popup.current, button = trigger.current;
    if (!tip || !button) return;
    if (!tip.matches(":popover-open")) tip.showPopover();
    const anchor = button.getBoundingClientRect(), box = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(16, Math.min(anchor.left, innerWidth - box.width - 16))}px`;
    tip.style.top = `${anchor.bottom + 8 + box.height <= innerHeight - 16 ? anchor.bottom + 8 : Math.max(16, anchor.top - box.height - 8)}px`;
  };
  const leave = () => {
    cancelHide();
    if (!pinned.current && document.activeElement !== trigger.current) timer.current = setTimeout(hide, 150);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const close = () => hide();
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [open]);
  return <div className="field-info" onMouseEnter={show} onMouseLeave={leave}>
    <button ref={trigger} type="button" className="af-btn af-btn--clear af-btn--icon af-btn--sm af-btn--round"
      aria-label={`Подсказка: ${label}`} aria-describedby={id} aria-controls={id} aria-expanded={open}
      onFocus={show} onBlur={() => { if (!pinned.current) hide(); }}
      onClick={() => { if (pinned.current) { pinned.current = false; hide(); } else { pinned.current = true; show(); } }}>
      <span className="af-btn__icon af-btn__icon--info" aria-hidden="true" />
    </button>
    <div ref={popup} id={id} role="tooltip" popover="auto" className="af af-card af-card--inner af-body af-body--md field-tooltip"
      onMouseEnter={cancelHide} onMouseLeave={leave}
      onToggle={event => { const visible = event.currentTarget.matches(":popover-open"); setOpen(visible); if (!visible) pinned.current = false; }}>
      {children}
    </div>
  </div>;
}
export function Score({ value, rating }: { value?: number;rating?:{score:number;details?:unknown} }) {
  if(ratingEvidence(rating)?.score_status==="not_defined")return <span className="no-score">Оценка не определена</span>;
  if(rating)value=ratingScoreValue(rating);
  if (value === undefined)
    return (
      <span className="no-score" aria-label="Оценка отсутствует">
        —
      </span>
    );
  return (
    <span
      className={`score ${value >= 75 ? "high" : value >= 45 ? "medium" : "low"}`}
    >
      <span>
        {Number(value).toLocaleString("ru-RU", { maximumFractionDigits: 2 })}
      </span>
      <i style={{ width: `${value}%` }} />
    </span>
  );
}
export function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <div className="af-alert af-alert--danger notice" role="alert">
      {message}
    </div>
  ) : null;
}
