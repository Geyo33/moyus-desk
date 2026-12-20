# Make your own topic

You can have Moyu study almost anything: a chapter of your course, a language, a hobby.

## How it works

An AI chat (Claude, ChatGPT, Gemini…) writes the topic for you. Moyu gives you the instructions to paste in the chat, then you bring the chat's answer back to Moyu. A free account on the chat site is enough.

You need about ten minutes the first time.

## 1. Fill in the form

Click Moyu and choose **Create topic…**.

<img src="images/create-form.png" width="380" alt="The Create a topic form: Subject is The water cycle, Level is middle school, Explain in is English.">

**Subject**, **Level** and **Explain in** are required. The rest is optional.

| Field | What to write |
| --- | --- |
| **Subject** | What you want to study. Be precise: "French conditional" works better than "French". |
| **Level** | How hard it should be, in your own words: "beginner", "high school", "B1". |
| **Explain in** | The language of the questions and explanations. |
| **Language to learn** | Only if you are learning a language, for example "Spanish". Leave it empty for everything else. |
| **I'll add my own files** | Tick this if you have a course, notes or a PDF. The questions will then come from your files. |
| **AI chat to use** | The chat site you want to use. For **Other…**, type the site's address, starting with `https://`. |

**More options** holds three more choices. You can leave them as they are.

- **Exercises before the exam**: how many questions the topic has (10 to 40). Moyu asks them all, then takes the exam.
- **Pass score (%)**: the score Moyu needs to pass.
- **Include written answers (graded by AI)**: adds questions where you write one or more sentences. They need [AI grading](../README.md#ai-grading-optional). Without it, Moyu skips them.

Then click the purple button, "Copy instructions & open Claude". (The name changes with the chat you picked.) Your browser opens the chat site.

## 2. Give the instructions to the chat

Moyu now shows you the steps. Keep this window open.

<img src="images/create-steps.png" width="380" alt="The Instructions copied screen, with the steps to follow in the chat.">

1. If the chat has a "thinking" or "reasoning" mode, turn it on. It makes fewer mistakes. It is often near the chat box or next to the model's name. If you don't find it, go on without it.
2. If you ticked **I'll add my own files**, add your files to the chat.
3. Click in the chat box, press Ctrl+V and send. It's a long text in English. That's normal, and you don't need to read it.
4. If the chat asks you a question first, answer it in the chat. Sometimes it wants to split a big subject into parts, or asks about something in your files that looks wrong. If you agree with what it says, "Yes, go ahead" is enough. If you accept several parts, see [If the chat makes several parts](#if-the-chat-makes-several-parts).
5. Wait until it finishes. This can take a few minutes.

## 3. Copy the chat's answer

The answer is long. It has some normal text, then a block of code that starts like this:

```
{
  "format": "moyus-desk/topic",
  "version": 1,
  "meta": {
    "title": "The water cycle",
    "description": "How water moves between the sea, the sky and the ground.",
    "level": "middle school",
    "uiLanguage": "en",
    "targetLanguage": null,
    "sources": ["general knowledge"]
  },
  …
```

You don't need to understand it. It is the topic, written in a form that Moyu can read.

Copy the whole answer: most chats have a copy button under it. If you don't see one, copy only the block of code with its own copy button. Extra text is fine, because Moyu finds the topic by itself.

If the chat put the topic in a separate file or side window, copy the text from there.

## 4. Paste it into Moyu

Go back to Moyu and click **Go to import**. If you closed the window, click Moyu and choose **Import topic…**.

<img src="images/import-paste.png" width="380" alt="The Import a topic screen, with the buttons Paste from clipboard and Open file.">

Click **Paste from clipboard**. (**Open file…** is for a topic you have as a file.)

Moyu checks the topic. If everything is fine, you see what is in it:

<img src="images/import-ready.png" width="380" alt="The Water cycle topic, checked and ready, with the Save to library button.">

Click **Save to library**, then **Study this**. Moyu starts studying your topic. (If you came from the Welcome window, the button is **Continue**.)

A line with ⚠ is only a remark. You can still save the topic.

## If the answer comes in several pieces

A long topic doesn't always fit in one answer. The chat's answer then ends with a line like *Say "next" for the rest of this part*, and Moyu shows this after you paste it:

<img src="images/import-next.png" width="380" alt="Moyu says: Answer 1 received, 12 exercises so far, then asks for answer 2.">

1. Go back to the same chat, type `next` and send.
2. Copy the new answer.
3. Paste it into Moyu too, with **Paste from clipboard**.

Do this again until Moyu shows the topic with the **Save to library** button. You can close the window in between: Moyu keeps what you already pasted.

## If the chat makes several parts

For a big subject, the chat may propose several parts. Each part is a topic of its own, and together they make a series: part 2 opens when Moyu passes the exam of part 1.

1. Paste part 1 into Moyu. Moyu shows the list of parts, and which ones it is waiting for.
2. Type `next` in the same chat, copy the new answer and paste it too. Do this for every part.
3. If a part has problems, click **Fix…** next to it, then **Copy fix request**. Paste it in the chat and send. Back in Moyu, click **Back to series** and paste the new answer.
4. When every part has a ✓, click **Preview series**, then **Save series to library**.
5. Click **Study part 1**.

## If Moyu finds problems

AI chats make small mistakes, so this happens often. It isn't your fault, and the chat can fix it.

<img src="images/import-problems.png" width="380" alt="Moyu found one problem in a topic, with the buttons Copy fix request and Paste new answer.">

You don't need to understand the red text: it is for the chat.

1. Click **Copy fix request**.
2. Go back to the same chat, paste it and send.
3. Copy the new answer.
4. In Moyu, click **Paste new answer**, then **Paste from clipboard**.

Two other messages you may see:

- *No topic found in what you pasted*: you probably pasted something else, such as the instructions. Copy the chat's answer again, then paste it.
- *Answer 2 couldn't be read (cut off or broken)*: click **Copy fix request**, paste it in the same chat, then paste the new answer.

If there are still problems after two or three tries, start again in a new chat, or try another AI chat.

## Tips

- **Subject**: choose one chapter, not a whole book. Small topics give better questions.
- Use the chat's thinking mode if it has one.
- AI chats can be wrong. If an answer surprises you, check it in your course or another source.
- Using your own files? Remember that you are sending them to the chat site. Don't add anything private.

## Examples

These topics come with Moyu. You can look at them to see what a finished topic contains:

- [General knowledge](../app/src/lib/topics/samples/general-knowledge.json)
- [Spanish for beginners](../app/src/lib/topics/samples/spanish-basics.json)
- [Practical Chinese conversation (B1)](../app/src/lib/topics/samples/chinese-conversation.json), with written answers
- The Solar System, in three parts: [the planets](../app/src/lib/topics/samples/solar-system-1.json), [the Sun and the Moon](../app/src/lib/topics/samples/solar-system-2.json), [moons, dwarf planets and comets](../app/src/lib/topics/samples/solar-system-3.json)

Want to write a topic by hand, or with your own tool? The file format is described in the [core spec](core-spec.md).
