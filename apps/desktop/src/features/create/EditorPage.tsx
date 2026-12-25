import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useParams, useSearchParams } from "react-router-dom";
import { DocumentIdContext } from "@/lib/assets";
import { useWide } from "@/stores/ui";
import { DocumentWorkspace } from "./document/DocumentWorkspace";
import { OpeningDocument } from "./document/Paper";
import { useDocuments } from "./hooks";
import { OpeningDeck, SlideEditor } from "./slides/SlideEditor";
import { TopBar } from "./slides/TopBar";
import { useDocumentSession } from "./useDocumentSession";

/** An open piece of work: slides in the slide editor, everything else as a page of text. */
export function EditorPage() {
  const { docId = "" } = useParams();
  return <OpenWork docId={docId} key={docId} />;
}

function OpenWork({ docId }: { docId: string }) {
  const { t } = useTranslation("create");
  const [params, setParams] = useSearchParams();
  const src = params.get("src") ?? "", request = params.get("request");
  const sources = useMemo(() => src.split(",").filter(Boolean), [src]);
  const session = useDocumentSession(docId, sources), { local, failed } = session;
  // The kind is known from the list before the document itself arrives, so the page opens in its final frame.
  const list = useDocuments(), slides = (local?.kind ?? list.data?.find((d) => d.id === docId)?.kind) === "slides";
  useWide(true); // writing has the whole window; the lamp opens the app's menu

  const used = useCallback(() => { const next = new URLSearchParams(params); next.delete("request"); setParams(next, { replace: true }); }, [params, setParams]);
  const pickSources = useCallback((ids: string[]) => { const next = new URLSearchParams(params); if (ids.length) next.set("src", ids.join(",")); else next.delete("src"); setParams(next, { replace: true }); }, [params, setParams]);
  if (!local) {
    // while the kind is unknown there is only the bar that both editors share: the way back, and the lamp where it stays
    if (list.isPending && !failed) return <div className="flex h-full flex-col"><TopBar /><p role="status" className="sd-late p-6 text-[0.84375rem] text-muted">{t("editor.opening")}</p></div>;
    const Opening = slides ? OpeningDeck : OpeningDocument;
    return <Opening failed={failed} onRetry={() => void session.reload()} />;
  }
  const work = { session, doc: local, sources, onSources: pickSources, request, onRequestUsed: used };
  return <DocumentIdContext.Provider value={docId}>{slides ? <SlideEditor {...work} /> : <DocumentWorkspace {...work} />}</DocumentIdContext.Provider>;
}
