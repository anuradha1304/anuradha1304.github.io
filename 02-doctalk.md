# DocTalk

## What DocTalk is
DocTalk is a retrieval-augmented question answering system over long PDF
documents. You give it a document, ask a question in plain English, and it
answers using passages retrieved from that document rather than from the model's
own memory.

## How DocTalk performs
It handles documents of around 40 pages and returns an answer in a few seconds.

## How DocTalk is built
Python. The document is split into passages, each passage is embedded into a
vector, and a question is answered by embedding the question, finding the
nearest passages by vector similarity, and passing those passages to a language
model as context.

## Where to find DocTalk
The code is at github.com/anuradha1304/rag-bot
