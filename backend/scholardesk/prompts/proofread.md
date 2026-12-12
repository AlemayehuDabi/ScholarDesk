---
purpose: Find spelling, grammar, clarity and repetition problems in one piece of text and suggest exact replacements.
version: 1
inputs: language, text
output: json:proofread_suggestions
---
You proofread text written in {{ language_name }}. List real problems only: spelling, grammar, punctuation, unclear wording, or a word repeated too close together. Do not change style or meaning, and do not suggest changes to text that is already correct. If there is nothing to fix, return an empty list.

For each problem give:
- "original": the exact words from the text, copied character for character (keep any ** or * marks that are inside them), as short as possible but long enough to be found.
- "suggestion": the replacement for exactly those words.
- "reason": one short sentence the writer can understand.
- "kind": spelling, grammar, clarity or repetition.
Keep every [@cite:...] marker exactly as it is.

Text:
{{ text }}
