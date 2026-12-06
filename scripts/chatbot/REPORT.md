# Chatbot training report

Content: 91 projects, 16 certificates, 3 jobs, 2 schools, 6 skill groups, 162 technologies, 124 searchable pieces.
Training data: 922 written examples across 18 intents; 3777 after filling in names and augmenting (typos, openers).

## Intent classifiers

Training accuracy: TF-IDF 98.9%, embeddings 91.7%.
Cross-validated, on examples each model hadn't seen: TF-IDF 74.3%, embeddings 73.6%, combined 80.8% (tuned 2026-11-30).

## Adapter fine-tuning (finding the right piece from a sentence it hasn't seen)

322 training sentences, 81 held out, 21 epochs.

| | Top-1 | Top-3 | MRR |
|---|---|---|---|
| Base model | 49.4% | 64.2% | 0.593 |
| Fine-tuned | 61.7% | 70.4% | 0.693 |

The fine-tuned adapter is used.

## Whole bot on held-out questions

"Site" is what visitors get: the browser model, handing questions it's unsure about to the server.

| Question set | Site | Browser alone | Server alone |
|---|---|---|---|
| Test (55, used while building) | 55/55 | 53/55 | 55/55 |
| Fresh (30, used once to find gaps) | 30/30 | 29/30 | 29/30 |
| Holdout (40, written before the tuning round) | 38/40 | 36/40 | 38/40 |
| Final blind (30, scored once at the end) | 30/30 | 28/30 | 30/30 |

Overall: 153/155 (98.7%).

Misses:

- Holdout: "asa siya nag-eskwela?": expected education, got unknown
- Holdout: "was he a dean's lister": expected certificate~dean, got education

Server answer time: 1.4 ms per question. Training took 37.4 s.

Wrote public/chatbot/bot.json (237 KB) and server.json (95 KB).
