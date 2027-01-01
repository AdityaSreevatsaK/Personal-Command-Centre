# Learning corner

Owner-only page at `/learning`: your own questions and answers to study. Signing in is enough. It uses the table of [Outings](outings.md) (0021) and the same key, so it needs no migration, secret or switch.

## What it does

- A question needs a topic and a question. The short answer can come later: until then the card says "No answer yet". More detail and up to ten sources are optional, and more detail needs a short answer first.
- Answers stay hidden until "Show answer", which shows the short answer, all the detail and the sources together. "Hide all answers" closes everything.
- Topics are free text, with those in use offered. The list can be narrowed to one topic, with buttons for up to ten topics and a drop-down list for more.
- Search covers questions, topics, answers and detail, in the browser. When the words are only in the answer, the card says so without showing it.
- Text can use the same formatting as Notes, and HTML is shown as typed. A source must be an http or https address. It opens in a new tab.
- Deleting asks first. There is no Undo.
- A failed or refused save keeps what was typed. After a lost reply the page asks whether the save happened and does not send it again by itself. If the question was changed elsewhere, you choose which version to keep.

## Practice

"Practice" opens `/learning/practice`: one question at a time, in random order, with the answer hidden until it is asked for.

- Every question comes once before any comes again. After the last one, "Shuffle again" starts a new order that does not begin with the question that came last.
- "Topics" limits practice to one or more topics. Questions already seen do not come again when the choice changes. Questions added or deleted meanwhile are taken into account.
- A question without an answer says so and offers "Add answer", which leads back to the same question.
- Keys: Enter shows the whole answer, with the detail and the sources. The right and left arrows go to the next and the previous question.
- Nothing is stored or marked. The round goes on after a look at another page, and is gone when the page is reloaded.

The order is worked out in `apps/web/src/modules/learning/learning-practice.ts`.

## Adding many at once

"Add many" takes a list as plain text and shows a preview before anything is saved. "Copy these instructions" copies the rules below, for example for an assistant that prepares the list.

- A line with only `===` stands between two questions.
- Each part starts on a new line with its name and a colon, in this order: `Topic`, `Question`, `Answer`, `Detail`, `Source`, `Checked`. Only the question is always needed. Without a topic, a question takes the topic of the one above it.
- `Source` is a name, a `|` and an address, one line for each. `Checked` is the day the sources were looked at, as YYYY-MM-DD.
- Lines between two code fences are never read as names or separators.
- Up to 200 questions at once.

~~~
Topic: Python
Question: What is the difference between a list and a tuple?
Answer: A list can be changed after it is made. A tuple cannot.
Detail:
A tuple can be a dictionary key, as long as everything inside it is hashable.

```
start = (3, 4)
names = {start: "home"}
```
Source: Python documentation | https://docs.python.org/3/library/stdtypes.html
Checked: 2026-12-30
===
Question: What makes a function a generator?
~~~

An entry with a problem names its line and is left out. A question that is already saved, or stands twice in the list, is marked and not ticked. If adding breaks off, "Add the rest" goes on with the same ids and keys, so nothing is added twice. It works until the page is reloaded.

The rules and the example in the app are in `apps/web/src/modules/learning/learning-list.ts`. Change them here too.

## Storage

One encrypted record for each question in `page_record`, kind `learning`, with its own derived key: see [security boundaries](../security/BOUNDARIES.md#private-records-encrypted-by-the-server). The content has a version, `v`, so that a field can be added without a migration. Practice stores nothing. If marks are ever added, they should be a small record of their own.

There is room for 1,000 questions of up to 32 KB each, and 1.5 MB together. The total keeps the nightly backup below its 7 MB limit. The page enforces the total; the Worker enforces the other two.

`/api/v1/library/learning` works like the [Outings routes](outings.md#storage), through the same code (`page-record-route.ts`).

**Way back:** an older release has no such page and reads only its own kind. The questions stay sealed and untouched, are still in the nightly backup, and return with the newer release.
