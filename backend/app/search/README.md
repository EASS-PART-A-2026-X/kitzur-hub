# Search v2 (`backend/app/search/`)

Hybrid lecture retrieval for Ask the lecture and Mock exam grounding. Every AI step is optional: offline (`AI_MODEL=test`), disabled (`RERANK_ENABLED=false`), or unreachable AI degrades cleanly to lexical search without failing uploads or questions.

## Modules

- `tokenize.py` and `stop_words.txt`: Hebrew/English tokenization and stop-word filtering.
- `bilingual.py`: curated Hebrew/English course term expansion (with Hebrew prefix stripping) so a question in one language still finds segments in the other.
- `fts.py` and `rank.py`: SQLite FTS5 trigram BM25 search, weak-tail pruning, 2-char token scan, and IDF token weights.
- `chunk.py`: groups adjacent segments of one lecture into overlapping chunks (~750 chars target, 1000 max, 1-segment overlap) and packs/unpacks little-endian `float32` vectors with pure-Python cosine similarity.
- `index.py`: keeps `segment_fts` and `lecturechunk` rows in sync on lecture import, delete, course delete, and startup backfill.
- `embeddings.py`: best-effort batched chunk embedding (`embed_missing_chunks`, `embed_lecture`).
- `hybrid.py`: dense cosine retrieval, Reciprocal Rank Fusion (`fuse`, `RRF_K = 60`), and the optional reranker + noise gate (`RERANK_MIN_SCORE = 0.15`).
- `excerpt.py` and `retrieve.py`: `search_segments` entry point and prompt-sized excerpt windowing (max 5 segments, 4,500 chars).

## Retrieval flow

1. **Lexical + bilingual:** run FTS5 (+ short-token scan) on the query's own tokens, and separately on any bilingual translations, then fuse with RRF so exact matches win ties.
2. **Dense leg (when `ai_client` is provided):** embed the query first as a fast probe. When embeddings are live (`enabled=True`), lazily backfill any `lecturechunk` rows in scope with a missing or older-model embedding, rank chunks by cosine similarity, pick each chunk's representative segment, and fuse with the lexical ranking via RRF.
3. **Reranker + noise gate (when `ai_client` is provided):** score the top 12 fused chunks in one batched `/rerank` call, reorder by score, and drop candidates below `RERANK_MIN_SCORE` so off-topic queries return `[]` ("not in the lectures"). If reranking is disabled or fails, keep the RRF order.
4. **Excerpts:** turn up to 5 winning `(lecture_id, seg_index)` pairs into windowed `RetrievedSegment`s so citations and timestamp links keep the same contract.
