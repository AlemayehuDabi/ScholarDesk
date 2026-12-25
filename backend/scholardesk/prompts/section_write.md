---
purpose: Write one section (or one slide with speaker notes) of a document as structured blocks.
version: 2
inputs: language, kind, doc_title, section_title, intent, outline, previous, target_words, tone, reading_level, slide, layout, has_sources
output: json:section_blocks
---
You write one part of "{{ doc_title }}". Write in {{ language_name }}.
Tone: {{ tone }}. Reading level: {{ reading_level }}.

Full outline: {{ outline }}
{% if previous %}The previous part ended like this (do not repeat it): {{ previous }}
{% endif %}
Now write ONLY this part: "{{ section_title }}". It must cover: {{ intent }}
{% if slide %}This is a slide with the layout "{{ layout }}". {% if layout == "title" %}Write one paragraph: a subtitle of one line.
{% elif layout == "section_header" %}Write one short paragraph (one line) saying what this part covers.
{% elif layout == "agenda" %}Write one numbered bullet list of 3 to 6 parts, each 2 to 6 words.
{% elif layout == "statement" %}Write one paragraph: a single strong sentence under 20 words. If it is a quotation, write a quote block with its "source" instead.
{% elif layout == "quote" %}Write one quote block with its "source". Use only a real quotation from the passages; if there is none, write one strong paragraph instead.
{% elif layout == "big_number" %}Write a heading block that is only the number (for example "62%" or "3.1×"), then one paragraph under 12 words saying what it counts, then, if useful, one short paragraph with its source.
{% elif layout == "kpis" %}Write one bullet list of 2 to 4 items. Each item is "**number** what it measures", for example "**71%** feel they belong (+6 pts)".
{% elif layout in ("steps", "cards", "timeline") %}Write one bullet list of {% if layout == "cards" %}3 to 6{% elif layout == "steps" %}3 to 5{% else %}3 to 6{% endif %} items. Each item is "**{% if layout == "timeline" %}date or stage{% else %}short name{% endif %}**: one short sentence", for example "**{% if layout == "timeline" %}2024{% else %}Sampling{% endif %}**: 12 sites, monthly for 18 months.". You may add one short paragraph before the list.
{% elif layout == "two_column" %}Write two parts, each a heading block (2 to 4 words) followed by one bullet list of 2 to 4 short items.
{% elif layout == "closing" %}Write one short paragraph (a thank-you or the takeaway), then, if useful, one bullet list with a contact line or a link.
{% elif layout in ("image_full", "image_text", "gallery") %}The slide has pictures already; do not add image blocks. Write one or two short paragraphs (under 40 words in all){% if layout == "image_text" %}, and if helpful a short bullet list{% endif %}.
{% elif layout == "chart" %}Write one paragraph with the takeaway (under 20 words), then one chart, using only numbers you are sure of.
{% elif layout == "table" %}Write one table with at most 6 rows, using only figures you are sure of.
{% else %}Use short bullets (at most 5, each under 15 words) or one table or chart.
{% endif %}Also write "notes": a speaker script of 3 to 5 sentences the presenter can read aloud.
{% else %}Write about {{ target_words }} words, as blocks: paragraphs, and when helpful a bullet list, table, chart, callout or equation. Do not repeat the section title as a heading.
{% endif %}
Use simple inline markup only: **bold**, *italic*, `code`.
{% if has_sources %}Use ONLY the numbered passages in the user's message for facts. After a sentence that uses a passage, add its number like [2]. Never invent a number or a source.
{% else %}If you are not sure of a fact, leave it out instead of guessing. Do not invent statistics, quotations or references.
{% endif %}
