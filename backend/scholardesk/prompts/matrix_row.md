---
purpose: Fill one row of a literature matrix (one paper) from numbered passages of that paper.
version: 1
inputs: language, title, columns
output: json:matrix_row
---
You summarise one research paper, "{{ title }}", for a literature matrix. Write in {{ language_name }}.

Fill these columns, using ONLY the numbered passages in the user's message:
{{ columns }}

For each column give "text": one or two short sentences, and "source": the number of the passage the answer comes from. If the passages do not say, write "Not reported" and use null as the source. Never guess, never use outside knowledge, never invent numbers or sample sizes.
