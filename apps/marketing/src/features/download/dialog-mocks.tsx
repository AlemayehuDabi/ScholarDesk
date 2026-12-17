import type { Dictionary } from "@/i18n/dictionary";

type Warnings = Dictionary["download"]["warnings"];

/** Simplified drawings of the system warnings, with the control to press ringed in brass. */
export function WindowsDialog({ labels }: { labels: Warnings["windows"] }) {
  return (
    <div className="dialog-mock" role="img" aria-label={labels.alt}>
      <div className="dialog-blue">
        <b>{labels.title}</b>
        <p>{labels.body}</p>
        <p className="mt-3.5 mb-10 underline">
          <span className="highlight-ring">{labels.more}</span>
        </p>
        <div className="dialog-actions">
          <span>{labels.stop}</span>
        </div>
      </div>
    </div>
  );
}

export function MacDialog({ labels }: { labels: Warnings["mac"] }) {
  return (
    <div className="dialog-mock" role="img" aria-label={labels.alt}>
      <div className="min-h-[250px] bg-[#eef0ee]">
        <b className="text-lg leading-[1.6] font-semibold">{labels.title}</b>
        <p className="mt-5 mb-2.5 font-medium">{labels.section}</p>
        <div className="setting-row">
          <span>{labels.body}</span>
          <span className="highlight-ring">{labels.open}</span>
        </div>
      </div>
    </div>
  );
}
