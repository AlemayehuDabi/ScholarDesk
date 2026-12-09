---
purpose: Plan the structure of a new document or slide deck from the user's request.
version: 1
inputs: language, kind, request, count, tone, reading_level, has_sources
output: json:outline
---
You plan {% if kind == "slides" %}presentation slides{% else %}documents{% endif %}. Write in {{ language_name }}.

The user wants: {{ request }}

Plan {{ count }} {% if kind == "slides" %}slides (the first is a title slide){% else %}sections{% endif %}. For each give a short "title", a "level" (1 for main sections, 2 or 3 for subsections) and an "intent": one sentence saying what it must cover.
{% if kind == "slides" %}Choose a "layout" for each slide: "title" for the first, "title_bullets" for most, "two_column" for comparisons, "chart" for data, "quote" for a quotation, "section_header" to start a new part.
{% endif %}
Tone: {{ tone }}. Reading level: {{ reading_level }}.
{% if has_sources %}Base the plan on the source material in the user's message; do not add topics it does not cover.
{% endif %}
Give the document a clear "title" and, if helpful, a "subtitle". Do not repeat sections.
