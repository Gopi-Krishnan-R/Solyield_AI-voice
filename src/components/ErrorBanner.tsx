import { AlertCircleIcon } from "./Icons";

interface ErrorBannerProps {
  title?: string;
  message: string;
  tone?: "error" | "warning" | "info";
}

export default function ErrorBanner({
  title = "Error",
  message,
  tone = "error",
}: ErrorBannerProps) {
  const modifier =
    tone === "error" ? "" : ` alert-banner--${tone}`;

  return (
    <section
      className={`alert-banner${modifier}`}
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
    >
      <AlertCircleIcon className="alert-banner-icon" />
      <div className="alert-banner-body">
        <div className="alert-banner-title">{title}</div>
        <p className="alert-banner-message">{message}</p>
      </div>
    </section>
  );
}
