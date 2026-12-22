import clsx from "clsx";
import { AppWindow } from "@/components/ui/app-window";
import { ChapterEyebrow } from "@/features/landing/chapters";
import type { PageContext } from "@/lib/page";

const FILE_TYPES = [
  { extension: "PDF", color: "bg-[#a8483c]" },
  { extension: "PPTX", color: "bg-[#b7622e]" },
  { extension: "DOCX", color: "bg-[#36598f]" },
  { extension: "JPG", color: "bg-[#67558f]" },
];

export function Ask({ t }: PageContext) {
  const { title, lead, shotAlt, files } = t.landing.ask;
  return (
    <section className="section section-mist overflow-hidden" id="ask">
      <div className="wrap split split-center split-narrow">
        <div className="stack">
          <ChapterEyebrow anchor="ask" t={t} />
          <h2 className="heading-2">{title}</h2>
          <p className="lead">{lead}</p>
          <ul className="icon-list">
            {files.map((file, index) => (
              <li key={file.name}>
                <span className={clsx("file-badge", FILE_TYPES[index]?.color)}>
                  {FILE_TYPES[index]?.extension}
                </span>
                <span>
                  <b>{file.name}</b>
                  <small>{file.note}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="bleed">
          <AppWindow shot="chat" alt={shotAlt} />
        </div>
      </div>
    </section>
  );
}
