"""Lecture transcript search: SQLite FTS5 trigram index, sync helpers, and windowed retrieval.

Developer note: the trigram tokenizer matches any 3-character substring, so a Hebrew
query word finds the same word with prefixes (``ב``, ``ל``, ``ה``) or suffixes attached,
which a word tokenizer would miss.
"""
