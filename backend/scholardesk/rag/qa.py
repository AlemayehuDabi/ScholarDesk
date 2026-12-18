"""Grounded Q&A chat mode ("qa"): retrieve from the user's library, answer with [n] citations."""

from __future__ import annotations

from typing import Any

from scholardesk.api.deps import AppContext
from scholardesk.chat.service import CHAT_MODES, PartialReply
from scholardesk.jobs.manager import JobCancelled, JobContext
from scholardesk.llm.client import Cancelled, fit_to_budget
from scholardesk.llm.prompts import render
from scholardesk.rag.cite import map_citations, numbered_context
from scholardesk.rag.retrieve import Scope, grounded_search

NOT_COVERED = {
    "en": "I couldn't find this in the selected documents, so I won't guess. Try rephrasing, or select more documents.",
    "fr": "Je n'ai pas trouvé cela dans les documents sélectionnés, donc je ne vais pas deviner. Reformulez la question ou sélectionnez plus de documents.",
    "ar": "لم أجد هذا في المستندات المحددة، لذلك لن أخمّن. حاول إعادة صياغة السؤال أو حدّد مستندات أكثر.",
    "es": "No encontré esto en los documentos seleccionados, así que no voy a adivinar. Prueba a reformular la pregunta o selecciona más documentos.",
    "pt-BR": "Não encontrei isso nos documentos selecionados, então não vou chutar. Tente reformular a pergunta ou selecione mais documentos.",
    "de": "Ich habe dies in den ausgewählten Dokumenten nicht gefunden und rate daher nicht. Formulieren Sie die Frage um oder wählen Sie mehr Dokumente aus.",
    "tr": "Bunu seçilen belgelerde bulamadım, bu yüzden tahmin yürütmeyeceğim. Soruyu başka sözcüklerle sormayı deneyin veya daha fazla belge seçin.",
    "ru": "Я не нашёл этого в выбранных документах, поэтому не буду гадать. Попробуйте переформулировать вопрос или выберите больше документов.",
    "hi": "मुझे यह चयनित दस्तावेज़ों में नहीं मिला, इसलिए मैं अनुमान नहीं लगाऊँगा। प्रश्न को दूसरे ढंग से पूछें, या और दस्तावेज़ चुनें।",
    "ko": "선택한 문서에서 이 내용을 찾지 못해서 추측하지 않을게요. 질문을 다르게 표현하거나 문서를 더 선택해 보세요.",
    "zh-Hans": "在所选文档中没有找到相关内容，所以我不会猜测。请尝试换一种问法，或选择更多文档。",
    "ja": "選択したドキュメントからは見つかりませんでした。推測で答えることはしません。質問の言い方を変えるか、ドキュメントを追加で選択してください。",
}
NO_DOCUMENTS = {
    "en": "There are no ready documents in this scope yet. Upload a document in the Library first.",
    "fr": "Il n'y a pas encore de documents prêts dans cette portée. Importez d'abord un document dans la bibliothèque.",
    "ar": "لا توجد مستندات جاهزة في هذا النطاق بعد. ارفع مستندًا في المكتبة أولًا.",
    "es": "Todavía no hay documentos listos en este ámbito. Primero sube un documento a la Biblioteca.",
    "pt-BR": "Ainda não há documentos prontos neste escopo. Primeiro, envie um documento na Biblioteca.",
    "de": "In diesem Bereich gibt es noch keine bereiten Dokumente. Laden Sie zuerst ein Dokument in der Bibliothek hoch.",
    "tr": "Bu kapsamda henüz hazır belge yok. Önce Kitaplık'a bir belge yükleyin.",
    "ru": "В этой области пока нет готовых документов. Сначала загрузите документ в библиотеку.",
    "hi": "इस दायरे में अभी कोई तैयार दस्तावेज़ नहीं है। पहले लाइब्रेरी में कोई दस्तावेज़ अपलोड करें।",
    "ko": "이 범위에는 아직 준비된 문서가 없어요. 먼저 라이브러리에 문서를 업로드하세요.",
    "zh-Hans": "此范围内还没有就绪的文档。请先在资料库中上传文档。",
    "ja": "この範囲には、準備ができたドキュメントがまだありません。先にライブラリにドキュメントをアップロードしてください。",
}


def _pages_note(hits: list[Any]) -> str:
    pages = sorted({p for h in hits for p in (h.page_start, h.page_end) if p is not None})
    return f"Reading pages {pages[0]}–{pages[-1]}" if pages else "Reading the passages"


@CHAT_MODES.register("qa", label="Ask your documents", grounded=True)
def qa_mode(
    ctx: AppContext,
    job: JobContext,
    chat: dict[str, Any],
    history: list[dict[str, str]],
    language: str,
) -> tuple[str, list[dict[str, Any]]]:
    llm = ctx.services["llm"]
    question = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    job.progress(0.1, "Searching your documents")
    result = grounded_search(ctx, question, Scope.from_json(chat.get("scope")))
    if not result.hits:
        empty = NOT_COVERED if Scope.from_json(chat.get("scope")).pack_ids else NO_DOCUMENTS
        return empty.get(language, empty["en"]), []
    if not result.grounded:
        return NOT_COVERED.get(language, NOT_COVERED["en"]), []
    job.progress(0.3, _pages_note(result.hits))
    budget = max(400, llm.ctx_size - 1600)
    kept = fit_to_budget([numbered_context([h]) for h in result.hits], budget, llm.count_tokens)
    hits = result.hits[: max(1, len(kept))]
    prompt_user = f"Passages:\n\n{numbered_context(hits)}\n\nQuestion: {question}"
    prior = [m for m in history[:-1]][-4:]  # a little conversation context for follow-ups
    messages = [
        {"role": "system", "content": render("qa_grounded", language=language)},
        *prior,
        {"role": "user", "content": prompt_user},
    ]
    pieces: list[str] = []
    try:
        for piece in llm.stream_chat(messages, should_stop=lambda: job.cancelled, temperature=0.2):
            pieces.append(piece)
            job.token(piece)
    except (Cancelled, JobCancelled) as exc:
        raise PartialReply("".join(pieces).strip()) from exc
    text, citations = map_citations("".join(pieces), hits)
    if not citations:
        # The model answered without markers. Never leave a grounded answer untraceable: attach the best
        # retrieved passage, flagged so the UI can label it "related" instead of claiming it was quoted.
        _, citations = map_citations("[1]", hits)
        for c in citations:
            c["inferred"] = True
    job.op({"citations": citations})
    return text, citations
