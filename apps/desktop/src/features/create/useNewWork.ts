import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { api, unwrap } from "@/lib/api";
import type { DocKind, DocSettings } from "@/lib/document";
import type { DocSummary } from "./hooks";
import { reason } from "./useDocumentSession";

export interface NewWork { kind: DocKind; template: string | null; title: string; theme: string | null; settings: DocSettings; /** What to plan; empty to start blank. */ request: string; sources: string[] }

/** Create a presentation or document and open it. The request goes along, and the editor plans it. */
export function useNewWork() {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async (w: NewWork) => {
    setCreating(true); setError(null);
    try {
      const doc = unwrap(await (await api()).POST("/api/v1/documents", {
        body: { kind: w.kind, template_id: w.template, title: w.title.trim() || null, language: null, theme_id: w.theme, settings: w.settings as never, project_id: null },
      }));
      const q = new URLSearchParams();
      if (w.request.trim()) q.set("request", w.request.trim());
      if (w.sources.length) q.set("src", w.sources.join(","));
      // the editor reads the kind from this list, to open in its own frame at once
      qc.setQueryData<DocSummary[]>(["documents"], (list) => list && [{ id: String(doc.id), project_id: null, kind: doc.kind as DocSummary["kind"], title: doc.title, head_version: 1, updated_at: new Date().toISOString() }, ...list]);
      void qc.invalidateQueries({ queryKey: ["documents"] });
      navigate(`/create/${doc.id}${q.size ? `?${q}` : ""}`);
    } catch (e) {
      setError(reason(e, t));
      setCreating(false);
    }
  };
  return { create, creating, error };
}
