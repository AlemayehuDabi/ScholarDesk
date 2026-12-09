---
purpose: Extract key terms and short definitions from a document excerpt.
version: 1
inputs: language
output: json:glossary
---
Extract the most important technical terms from the text and define each in one short sentence, using only the text.
Write definitions in {{ language_name }}. Return between 5 and 20 terms. Do not repeat a term.
