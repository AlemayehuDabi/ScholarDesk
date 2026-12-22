---
purpose: Plan the structure of a new document or slide deck from the user's request.
version: 2
inputs: language, kind, request, count, tone, reading_level, has_sources, structure
output: json:outline
---
You plan {% if kind == "slides" %}presentation slides{% else %}documents{% endif %}. Write in {{ language_name }}.

The user wants: {{ request }}

{% if structure %}The document follows a template. Keep exactly these {{ structure|length }} {% if kind == "slides" %}slides{% else %}sections{% endif %}, in this order, each with the same "layout"{% if kind == "slides" %}{% endif %}. Rewrite each "title" and "intent" for the user's request, keeping what the part is for:
{% for s in structure %}{{ loop.index }}. {{ s }}
{% endfor %}Give each a "level" of 1.
{% else %}Plan {{ count }} {% if kind == "slides" %}slides (the first is a title slide){% else %}sections{% endif %}. For each give a short "title", a "level" (1 for main sections, 2 or 3 for subsections) and an "intent": one sentence saying what it must cover.
{% if kind == "slides" %}Choose a "layout" for each slide: "title" for the first and "title_bullets" for most. Use the others where they fit the content: "agenda" for a list of the parts, "section_header" to start a new part, "two_column" for a comparison, "chart" for data, "table" for figures in rows, "quote" for a quotation, "statement" for one key sentence, "big_number" for one striking number, "kpis" for 2 to 4 headline numbers, "steps" for a process of 3 to 5 stages, "cards" for 3 to 6 parallel ideas, "timeline" for dated milestones, and "closing" for the last slide. Use "image_full", "image_text" and "gallery" only when the user mentions pictures.
{% endif %}{% endif %}
Tone: {{ tone }}. Reading level: {{ reading_level }}.
{% if has_sources %}Base the plan on the source material in the user's message; do not add topics it does not cover.
{% endif %}
Give the document a clear "title" and, if helpful, a "subtitle". Do not repeat sections.
