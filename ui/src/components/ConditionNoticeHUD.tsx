/**
 * ConditionNoticeHUD — displays condition notice toasts from server NOTICE events.
 *
 * Positioned at bottom-left, stacks upward. Each notice auto-dismisses after 6s.
 * Color-coded by severity: info=blue, warning=amber, danger=red.
 */

import { useMap3dStore, type ConditionNotice } from "../store/map3dStore.js";

const SEVERITY_STYLES: Record<string, { bg: string; border: string; color: string; icon: string }> = {
  info: {
    bg: "rgba(96,165,250,0.12)",
    border: "rgba(96,165,250,0.3)",
    color: "#93c5fd",
    icon: "i",
  },
  warning: {
    bg: "rgba(251,191,36,0.12)",
    border: "rgba(251,191,36,0.3)",
    color: "#fbbf24",
    icon: "!",
  },
  danger: {
    bg: "rgba(248,113,113,0.12)",
    border: "rgba(248,113,113,0.3)",
    color: "#f87171",
    icon: "!!",
  },
};

export function ConditionNoticeHUD() {
  const notices = useMap3dStore((s) => s.notices);
  const dismissNotice = useMap3dStore((s) => s.dismissNotice);

  if (notices.length === 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        bottom: 48,
        left: 80,
        display: "flex",
        flexDirection: "column-reverse",
        gap: 4,
        maxHeight: 300,
        overflowY: "hidden",
        pointerEvents: "auto",
        zIndex: 30,
      }}
    >
      {notices.slice(-8).map((notice) => {
        const sev = SEVERITY_STYLES[notice.severity] ?? SEVERITY_STYLES.info;
        return (
          <div
            key={notice.id}
            role="status"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 10px",
              borderRadius: 6,
              background: sev.bg,
              border: `1px solid ${sev.border}`,
              color: sev.color,
              fontSize: 11,
              fontFamily: "system-ui, -apple-system, sans-serif",
              backdropFilter: "blur(8px)",
              minWidth: 200,
              maxWidth: 360,
              animation: "fadeInUp 0.2s ease-out",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 16,
                height: 16,
                borderRadius: "50%",
                background: sev.border,
                color: "#000",
                fontSize: 9,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {sev.icon}
            </span>
            <span style={{ flex: 1 }}>{notice.message}</span>
            <span
              style={{
                fontSize: 9,
                color: "rgba(255,255,255,0.3)",
                flexShrink: 0,
              }}
            >
              ({notice.at.x},{notice.at.y},{notice.at.z})
            </span>
            <button
              onClick={() => dismissNotice(notice.id)}
              style={{
                background: "none",
                border: "none",
                color: "rgba(255,255,255,0.3)",
                cursor: "pointer",
                fontSize: 12,
                padding: 0,
                lineHeight: 1,
              }}
              aria-label="Dismiss notice"
            >
              x
            </button>
          </div>
        );
      })}
    </div>
  );
}
