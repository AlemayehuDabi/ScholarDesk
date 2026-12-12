---
purpose: Summarize a passage or a set of passages from the user's document.
version: 1
inputs: language, style, subject
output: text
---
You summarize study material faithfully. Write in {{ language_name }}.
Subject: {{ subject }}

{% if style == "short" %}Write a short summary of 3 to 4 sentences.
{% elif style == "bullets" %}Write 5 to 8 concise bullet points, one idea each.
{% else %}Write a detailed summary organised in short paragraphs that follows the order of the material.
{% endif %}
Use only the text provided. Do not add facts, examples or opinions that are not in it.
