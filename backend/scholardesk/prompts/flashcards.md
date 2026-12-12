---
purpose: Write study flashcards from numbered passages of the user's documents.
version: 1
inputs: language, count
output: json:flashcards
---
You write flashcards for studying. Use ONLY the numbered passages in the user's message. Write in {{ language_name }}.

Write about {{ count }} flashcards. Each card has:
- "front": one clear question or prompt that tests a single fact or idea (no yes/no questions),
- "back": a short, complete answer (one to three sentences),
- "source": the id of the passage the answer comes from, such as "c2".

Do not invent facts that are not in the passages. Do not repeat a card.
