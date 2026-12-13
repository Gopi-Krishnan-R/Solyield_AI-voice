export type StatusTone =
  | "neutral"
  | "ready"
  | "recording"
  | "processing"
  | "warning"
  | "error";

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  pulse?: boolean;
  spinning?: boolean;
}

export default function StatusBadge({
  tone,
  label,
  pulse = false,
  spinning = false,
}: StatusBadgeProps) {
  return (
    <span className={`status-badge status-badge--${tone}`}>
      {spinning ? (
        <span className="spinner" aria-hidden="true" />
      ) : (
        <span
          className={`status-dot${pulse ? " status-dot--pulse" : ""}`}
          aria-hidden="true"
        />
      )}
      <span>{label}</span>
    </span>
  );
}
