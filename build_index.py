#!/usr/bin/env python3
"""
build_index.py — turn the notes in corpus/ into a search index the browser
                 can load and search with no server.

    pip install -r requirements.txt
    python build_index.py                 # real embeddings (downloads ~130MB once)
    python build_index.py --fake          # stub vectors, to test the pipeline
    python build_index.py --inspect       # print the chunks and stop

Output: search-index.json, which chunk 4 loads in the browser.

Nothing here runs at page-load time. Embedding happens once, on your machine,
and the result is a static file. That is the whole reason the search costs
nothing to run and needs no API key to search.
"""

import argparse
import base64
import hashlib
import json
import pathlib
import re
import sys

import numpy as np

CORPUS_DIR = pathlib.Path("corpus")
OUT_FILE = pathlib.Path("search-index.json")

MODEL_NAME = "BAAI/bge-small-en-v1.5"

# bge models were trained with an instruction prefix on the QUERY side only.
# Passages go in bare. Get this backwards and retrieval quality drops for no
# visible reason — the browser must use this exact string in chunk 4.
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "

# Shown as clickable chips under the search box. We embed them HERE, at build
# time, so clicking one in the browser needs no model at all: instant, and it
# works even if the 30MB model never loads. Typed questions are the only ones
# that need the model. Edit freely — then re-run this script.
SUGGESTIONS = [
    "What has she built with LLMs?",
    "Is she available for internships?",
    "How does DocTalk work?",
    "Does she know SQL?",
    "How can I contact her?",
]

# A note longer than this gets split further. Most hand-written notes are well
# under it, so the splitter below is a safety net rather than the main path.
MAX_CHARS = 900
OVERLAP_CHARS = 150


# ---------------------------------------------------------------------------
# 1. READING AND CHUNKING
#
# The corpus is written as atomic notes: one "## heading" per self-contained
# fact. That means the chunk boundaries are authored rather than guessed, which
# is the single biggest lever on retrieval quality when you own the source.
#
# split_long_note() exists for the cases where you don't — a README you didn't
# write, a transcript — and does the conventional thing: split on sentence
# boundaries, with overlap so a fact spanning a cut survives in one piece.
# ---------------------------------------------------------------------------

def split_long_note(text):
    """Split on sentence boundaries, packing up to MAX_CHARS, with overlap."""
    sentences = re.split(r"(?<=[.!?])\s+", text.strip())
    chunks, current = [], ""

    for sentence in sentences:
        if current and len(current) + len(sentence) + 1 > MAX_CHARS:
            chunks.append(current.strip())
            # Carry the tail of this chunk into the next one. Without overlap,
            # a fact that straddles the boundary is in neither chunk whole and
            # scores badly against both.
            current = current[-OVERLAP_CHARS:] + " " + sentence
        else:
            current = (current + " " + sentence) if current else sentence

    if current.strip():
        chunks.append(current.strip())
    return chunks


def read_corpus():
    """Every '## heading' section in corpus/*.md becomes one chunk."""
    if not CORPUS_DIR.is_dir():
        sys.exit("No corpus/ directory found. Create it and add .md notes.")

    # rglob, not glob: unzipping on Windows often nests the folder
    # (corpus/corpus/*.md), and that should not silently find nothing.
    files = sorted(CORPUS_DIR.rglob("*.md"))
    if not files:
        sys.exit(f"No .md notes found anywhere inside {CORPUS_DIR.resolve()}. "
                 "Check the files are actually in there.")

    chunks = []
    for path in files:
        raw = path.read_text(encoding="utf-8")

        # The '# Title' line is the document's subject. We prepend it to every
        # chunk's embedded text so a note titled "How DocTalk is built" still
        # matches a question that says "DocTalk" only in passing.
        title_match = re.search(r"^#\s+(.+)$", raw, re.MULTILINE)
        doc_title = title_match.group(1).strip() if title_match else path.stem

        sections = re.split(r"^##\s+", raw, flags=re.MULTILINE)[1:]
        if not sections:
            sys.exit(f"{path} has no '## ' sections — nothing to chunk.")

        for section in sections:
            lines = section.strip().split("\n", 1)
            heading = lines[0].strip()
            body = (lines[1].strip() if len(lines) > 1 else "")
            if not body:
                continue

            for piece in split_long_note(body):
                chunks.append({
                    "doc": doc_title,
                    "heading": heading,
                    "text": piece,
                    "source": path.name,
                    # What actually gets embedded: title + heading + body.
                    # What gets shown to the reader is "text" alone.
                    "embed": f"{doc_title} — {heading}. {piece}",
                })

    return chunks


# ---------------------------------------------------------------------------
# 2. EMBEDDING
# ---------------------------------------------------------------------------

_model = None

def embed_real(texts):
    global _model
    from sentence_transformers import SentenceTransformer
    if _model is None:
        print(f"Loading {MODEL_NAME} (first run downloads ~130MB)...")
        _model = SentenceTransformer(MODEL_NAME)
    model = _model
    print(f"Embedding {len(texts)} chunks...")
    # normalize_embeddings=True gives every vector length 1, which is what
    # lets the browser use a plain dot product as cosine similarity: no
    # square roots, no division, one multiply-add per dimension.
    return model.encode(texts, normalize_embeddings=True, show_progress_bar=True)


def embed_fake(texts, dims=384):
    """Deterministic nonsense vectors, for testing the pipeline offline.

    These retrieve garbage — that is fine. The point is to prove the chunking,
    quantization and JSON writing work before downloading a model.
    """
    out = np.zeros((len(texts), dims), dtype=np.float32)
    for i, t in enumerate(texts):
        seed = int(hashlib.sha256(t.encode()).hexdigest()[:8], 16)
        rng = np.random.default_rng(seed)
        v = rng.standard_normal(dims).astype(np.float32)
        out[i] = v / np.linalg.norm(v)
    return out


# ---------------------------------------------------------------------------
# 3. QUANTIZATION
#
# A 384-dimension float32 vector is about 3KB written as JSON numbers. The same
# vector as signed bytes is 384 bytes, and base64 of that is ~512 characters.
# Across 40 chunks that is the difference between a 120KB download and a 25KB
# one, and the ranking is unchanged: we only need the ORDER of the similarity
# scores to be right, not their exact values.
#
# Every component of a normalized vector is in [-1, 1], so multiplying by 127
# and rounding fits each one in a signed byte with no scaling factor to store.
# ---------------------------------------------------------------------------

def quantize(vectors):
    clipped = np.clip(np.round(vectors * 127.0), -127, 127).astype(np.int8)
    return [base64.b64encode(row.tobytes()).decode("ascii") for row in clipped]


def quantization_error(vectors):
    """How much ranking signal the int8 step actually costs, measured."""
    deq = np.clip(np.round(vectors * 127.0), -127, 127).astype(np.int8).astype(np.float32) / 127.0
    deq /= np.linalg.norm(deq, axis=1, keepdims=True)
    # Cosine between each original vector and its quantized self. 1.0 = lossless.
    return float(np.mean(np.sum(vectors * deq, axis=1)))


# ---------------------------------------------------------------------------
# 4. MAIN
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--fake", action="store_true",
                        help="stub vectors instead of the real model")
    parser.add_argument("--inspect", action="store_true",
                        help="print the chunks and exit without embedding")
    args = parser.parse_args()

    chunks = read_corpus()
    print(f"{len(chunks)} chunks from {len(list(CORPUS_DIR.rglob('*.md')))} files")

    lengths = [len(c["text"]) for c in chunks]
    print(f"chunk length: min {min(lengths)}, median {int(np.median(lengths))}, max {max(lengths)}")

    if args.inspect:
        for c in chunks:
            print(f"\n--- [{c['source']}] {c['doc']} — {c['heading']}")
            print(c["text"][:220] + ("..." if len(c["text"]) > 220 else ""))
        return

    texts = [c["embed"] for c in chunks]
    vectors = embed_fake(texts) if args.fake else embed_real(texts)
    vectors = np.asarray(vectors, dtype=np.float32)

    # Suggestions are QUERIES, so they get the query prefix. Passages above
    # did not. Mixing these up is the classic silent bge mistake.
    sugg_texts = [QUERY_PREFIX + q for q in SUGGESTIONS]
    sugg_vectors = embed_fake(sugg_texts) if args.fake else embed_real(sugg_texts)
    sugg_vectors = np.asarray(sugg_vectors, dtype=np.float32)

    fidelity = quantization_error(vectors)
    print(f"int8 fidelity: {fidelity:.5f} (1.0 would be lossless)")

    index = {
        "model": "fake-for-testing" if args.fake else MODEL_NAME,
        "dims": int(vectors.shape[1]),
        "query_prefix": QUERY_PREFIX,
        "quantization": "int8/127",
        "chunks": [
            {
                "doc": c["doc"],
                "heading": c["heading"],
                "text": c["text"],
                "source": c["source"],
                "v": q,
            }
            for c, q in zip(chunks, quantize(vectors))
        ],
        "suggestions": [
            {"q": q, "v": v} for q, v in zip(SUGGESTIONS, quantize(sugg_vectors))
        ],
    }

    OUT_FILE.write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    kb = OUT_FILE.stat().st_size / 1024
    print(f"\nWrote {OUT_FILE} — {kb:.1f} KB, {len(chunks)} chunks, "
          f"{len(SUGGESTIONS)} suggestions, {index['dims']} dims")
    if args.fake:
        print("NOTE: --fake vectors retrieve nonsense. Re-run without --fake to ship.")


if __name__ == "__main__":
    main()
