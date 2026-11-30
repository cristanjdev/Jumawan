# Portfolio chatbot

A chatbot that answers visitors' questions about Cristan's work. It is trained on this repository's own
content, costs nothing to run (no paid AI service, no Convex), and only ever answers from the portfolio,
so it can't make things up.

## How it answers

1. **In the browser** (`public/chatbot/bot.json`, about 200 KB, 75 KB compressed, loaded when the chat opens): a TF-IDF
   intent classifier, name matching and keyword search. It answers instantly.
2. **On the server** (`api/chat.ts`, a Vercel Function): when the browser model isn't sure, the question
   goes here. It adds an embedding model (potion-base-8M, MIT licence, `public/chatbot/model.bin`), a
   fine-tuned adapter on top of it and a second intent classifier. An answer takes about 1 ms.
3. **The reply** is put together from the content (`src/lib/chatbot/engine.ts`): project and certificate
   cards open their details window, and links scroll to a section or open a profile.

## Where things are

| File | What it is |
|---|---|
| `scripts/chatbot/dataset.ts` | Training examples per intent, and the held-out test sets |
| `src/data/chatbot/profile.json` | Hand-written facts: contact details, availability, FAQ answers |
| `scripts/chatbot/train.ts` | Training, evaluation and the quality gate |
| `scripts/chatbot/hyperparams.json` | Training settings chosen by `chatbot:tune` |
| `scripts/chatbot/REPORT.md` | The last training run's results |
| `src/lib/chatbot/` | The chatbot itself, shared by the browser and the server |
| `src/components/chatbot/` | The chat button and panel |

## Commands

| Command | When |
|---|---|
| `npm run dev` | Try it at http://localhost:8080 (the dev server also runs `/api/chat`) |
| `npm run chatbot:train` | After editing the dataset or profile (about 15 s). Vercel runs it on every build |
| `npm run chatbot:tune` | After big dataset changes: re-picks the training settings by cross-validation (several minutes) |
| `npm run chatbot:eval` | Scores the saved model on every held-out set and lists what it got wrong |
| `npm run chatbot:test` | Tests: reply format, safety, accuracy floor, API safeguards |

## Fixing a wrong answer

1. Find the kind of question (the intent) it should have been, and add 2–5 differently worded examples
   to `MORE_TRAINING` in `dataset.ts`. Use `{project}` / `{tech}` / `{company}` / `{school}` / `{cert}`
   where a real name goes.
2. Run `npm run chatbot:train` and check `REPORT.md`, then `npm run chatbot:test`.
3. Don't copy questions from the test sets into the training data: they are how you know the bot
   handles questions it has never seen. To measure again after many fixes, write a new set.

For a wrong *fact*, fix the content in the admin (and Publish) or `profile.json`; the bot only repeats them.

**Tools that no project shows** (MATLAB, for example): the bot says it's in the toolkit but no project
lists it. To give visitors more, add a sentence to `toolNotes` in `profile.json`, then retrain:

```json
"toolNotes": { "MATLAB": "Cristan used MATLAB for ... during ..." }
```

## Safeguards

- **Quality gate:** a training run that scores below 85% on the held-out questions doesn't replace the
  last good model, and a training error never fails the build. Either way, the site keeps working.
- **API:** same-site requests only, JSON only, 2 KB bodies, 300-character questions, 20 questions a
  minute per visitor. Logs record the intent and timing, never the question.
- **Privacy:** questions aren't stored anywhere. The bot gives the general location and public contact
  details from the site, never the street address or phone number.
