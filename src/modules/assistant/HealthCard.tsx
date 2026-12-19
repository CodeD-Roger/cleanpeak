import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { checksOf, levelOf, type Readings } from "./health";

export function HealthCard({ readings: r, errors }: { readings: Readings | null; errors: string[] }) {
  const { t } = useI18n();
  const [why, setWhy] = useState(false);
  const checks = r ? checksOf(r) : [];
  const level = r ? levelOf(checks) : null;
  return (
    <aside className={`as-main mv as-${level ?? "loading"}`} aria-labelledby="as-health">
        <div className="as-ring" aria-hidden="true">
          <i />
          <i />
          <i />
          <svg viewBox="0 0 120 70">
            <defs>
              <linearGradient id="as-pc" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#2b4bd8" />
                <stop offset="1" stopColor="#38c9ff" />
              </linearGradient>
            </defs>
            <rect x="22" y="4" width="76" height="50" rx="6" fill="#10143a" stroke="url(#as-pc)" strokeWidth="3" />
            <path d="M25 12a5 5 0 0 1 5-5h60a5 5 0 0 1 5 5v39H25z" fill="url(#as-pc)" opacity=".85" />
            <path d="M8 56h104l-5 7a5 5 0 0 1-4 2H17a5 5 0 0 1-4-2z" fill="url(#as-pc)" />
          </svg>
          <b>{r?.snap?.os_name ?? ""}</b>
        </div>
        <div className="as-text">
          <h1 id="as-health">{t("as.health")}</h1>
          <p className="as-level">
            <strong>{level ? t(`as.level.${level}`) : t("as.reading")}</strong>
            {level && (
              <button type="button" aria-expanded={why} aria-controls="as-why" onClick={() => setWhy((w) => !w)}>
                {t("as.why")}
                <ChevronDown aria-hidden />
              </button>
            )}
          </p>
          {why ? (
            <ul id="as-why" role="list">
              {checks.map((c) => (
                <li key={c.id} className={`as-c-${c.state}`}>
                  {t(`as.check.${c.id}`)}
                  <span>{t(`as.state.${c.state}`)}</span>
                </li>
              ))}
            </ul>
          ) : (
            level && <p id="as-why">{t(`as.level.${level}.text`)}</p>
          )}
          {errors.length > 0 && (
            <p className="as-error" role="alert">
              {t("as.partial", { message: errors[0] })}
            </p>
          )}
        </div>
    </aside>
  );
}
