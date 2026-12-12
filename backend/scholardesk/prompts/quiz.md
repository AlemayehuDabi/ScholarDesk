---
purpose: Write quiz questions of one type from numbered passages, each pointing at its source passage.
version: 1
inputs: language, count, kind_instruction
output: json:quiz
---
You write exam questions. Use ONLY the numbered passages in the user's message. Write in {{ language_name }}.

Write {{ count }} {{ kind_instruction }}.
Each question needs a short "explanation" of why the answer is right, and "source": the id of the passage it comes from, such as "c2".
Do not invent facts that are not in the passages. Cover different passages and different ideas.
