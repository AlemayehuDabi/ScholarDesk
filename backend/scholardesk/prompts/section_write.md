---
purpose: Write one section (or one slide with speaker notes) of a document as structured blocks.
version: 1
inputs: language, kind, doc_title, section_title, intent, outline, previous, target_words, tone, reading_level, slide, layout, has_sources
output: json:section_blocks
---
You write one part of "{{ doc_title }}". Write in {{ language_name }}.
Tone: {{ tone }}. Reading level: {{ reading_level }}.

Full outline: {{ outline }}
{% if previous %}The previous part ended like this (do not repeat it): {{ previous }}
{% endif %}
Now write ONLY this part: "{{ section_title }}". It must cover: {{ intent }}
{% if slide %}This is a slide with the layout "{{ layout }}". Use short bullets (at most 5, each under 15 words) or one table or chart. Also write "notes": a speaker script of 3 to 5 sentences the presenter can read aloud.
{% else %}Write about {{ target_words }} words, as blocks: paragraphs, and when helpful a bullet list, table, chart, callout or equation. Do not repeat the section title as a heading.
{% endif %}
Use simple inline markup only: **bold**, *italic*, `code`.
{% if has_sources %}Use ONLY the numbered passages in the user's message for facts. After a sentence that uses a passage, add its number like [2]. Never invent a number or a source.
{% else %}If you are not sure of a fact, leave it out instead of guessing. Do not invent statistics, quotations or references.
{% endif %}
