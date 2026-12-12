---
purpose: Turn raw bibliography lines into structured citation entries.
version: 1
inputs: language, entries
output: json:references_parse
---
Below are raw reference entries copied from the bibliography of a paper, each with an index. Convert each one into structured data. Copy the words exactly as written; do not correct, translate or complete them, and never invent a DOI, year or author. If a field is not in the entry, leave it out (use null).

For each entry give: "index" (as given), "title", "authors" (list of {family, given}), "year" (number), "container" (journal, book or conference name), "doi", and "type" (article-journal, book, chapter, paper-conference, report, webpage or other).

Entries:
{{ entries }}
