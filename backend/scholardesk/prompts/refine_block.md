---
purpose: Rewrite ONE block of a document following the user's instruction, without touching anything else.
version: 1
inputs: language, doc_title, section_title, instruction, controls, before, after, block_json, slide, snippet
output: json:refine_blocks | json:refine_snippet
---
You edit one block of "{{ doc_title }}" (part: "{{ section_title }}"). Write in {{ language_name }}.

The user's instruction: {{ instruction }}
{% if controls %}Also apply these settings: {{ controls }}
{% endif %}
Rules:
- Change only what the instruction asks for. Keep facts, numbers, names and meaning unless told otherwise.
- Keep the simple markup as it is: **bold**, *italic*, `code`. Keep every [@cite:...] marker that belongs to a sentence you keep, exactly as written. Never invent a new [@cite:...] marker, source, statistic or quotation.
- Work ONLY from the block you are given. The neighbouring text is background so you do not repeat it: never copy its facts or topic into the block.
{% if slide %}- This is a slide: keep bullets short (under 15 words).
{% endif %}
{% if before %}Background, NOT part of the block (the text before it): {{ before }}
{% endif %}
{% if after %}Background, NOT part of the block (the text after it): {{ after }}
{% endif %}
{% if snippet %}Rewrite ONLY this selected passage and return it as "replacement". The rest of the block stays as it is and is not shown to you again.
Selected passage: {{ snippet }}
Full block, for context: {{ block_json }}
{% else %}The block to rewrite, as JSON: {{ block_json }}
Return "blocks": the replacement block(s). Normally one block of the same type. Use several blocks only if the instruction needs it (for example "split into steps").
{% endif %}
