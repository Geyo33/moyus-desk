# Moyu's Desk

[![Checks](https://github.com/Geyo33/moyus-desk/actions/workflows/checks.yml/badge.svg)](https://github.com/Geyo33/moyus-desk/actions/workflows/checks.yml)

A small student who lives on your desktop and needs your help to study.

<img src="docs/images/moyu.gif" alt="Moyu studies at a pixel-art desk, raises a hand, and a question opens. After the answer, Moyu goes back to studying.">

Moyu studies a topic that you pick, and now and then asks you for help: that is really an exercise for you. After a set number of exercises, Moyu takes an exam built from your answers. If Moyu passes, you earn stars for clothes and desk items.

The name comes from 摸鱼 (*mō yú*, "touching fish"), a Chinese expression for slacking off at work.

**[Download for Windows 10 and 11](https://github.com/Geyo33/moyus-desk/releases/latest)**: free, and you don't need an account to use Moyu.

[Install](#install) · [Using Moyu](#using-moyu) · [Make your own topic](#make-your-own-topic) · [AI grading](#ai-grading-optional) · [Privacy](#privacy) · [How it's built](#how-its-built) · [License](#license)

## Install

1. Open the [latest release](https://github.com/Geyo33/moyus-desk/releases/latest) and, under "Assets", download the file named `MoyusDesk_<version>_x64-setup.exe`.
2. Your browser may say that the file "isn't commonly downloaded".
   - **Edge**: point at the download, click **…** → **Keep**, then **Show more** → **Keep anyway**.
   - **Chrome**: click **Keep** (or **…** → **Keep**) in the list of downloads.
3. Open the file. Windows may show "Windows protected your PC". Click **More info**, then **Run anyway**.
4. Follow the installer. You don't need admin rights. If an older version of Moyu is installed, choose **Do not uninstall**: the other choice turns off **Start Moyu when Windows starts**. At the end, leave **Run Moyu’s Desk** ticked and click **Finish**.

Moyu appears on your screen, says hello and helps you pick a first topic.

**Why the warnings?** The app isn't signed: the certificate that removes them costs money every year. The code is public, so anyone can check what the app does.

**If Windows says that Smart App Control blocked the app**, there is no way to allow just this one app. Moyu can't run on that PC for now.

### Updates

When a newer version is out, Moyu's menu shows **Update to** and its number. Click it, then **Install and restart**: Moyu closes for a moment and comes back, with your topics and stars. Nothing is installed until you click.

### Uninstall

First, in Moyu:

- If you set up AI grading, open **Provider** in Moyu's menu and click **Forget key** (for each service you used) or **Sign out**. Otherwise Windows keeps them.
- If Moyu starts with Windows, untick **Start Moyu when Windows starts** in **Settings**.

Then open Windows Settings → Apps → **Moyu’s Desk** → **Uninstall**. Your topics and progress stay on the PC, in case you come back. To erase them too, tick **Delete the application data**.

## Using Moyu

- **Click** Moyu to open the menu. **Help me study** gives you an exercise now, and **Topics** lets you change the topic.
- **Drag** Moyu to any place on your screen.
- Clicked **×**? Moyu is only hidden. Click the **fish icon** near the clock to bring it back. Windows may keep the icon behind the **^** arrow.
- **Right-click** the fish icon to turn on **Do not disturb** or to quit.
- Moyu asks for help about every 15 minutes while you use your computer. You can choose from 1 to 60 minutes in **Settings**. Moyu asks at most 40 times a day, unless you tick **No daily limit** there.
- When an app is fullscreen (a video, a game), Moyu goes behind it and doesn't ask.
- Not a good time? **Later** keeps the exercise waiting for you. **Skip** puts it back, and Moyu asks it again another time.

You can start with a topic that comes with the app: general knowledge, Spanish, Chinese, or the Solar System.

Passed exams earn stars ★. Spend them in the Wardrobe, where you can try things on before you buy:

<img src="docs/images/wardrobe.png" width="760" alt="Moyu with a long ponytail and a red sweater in a cozy bedroom, with a lamp and a mug on the desk, beside the Wardrobe window.">

## Make your own topic

An AI chat such as Claude, ChatGPT or Gemini writes the topic, and Moyu checks it. A free account on the chat site is enough.

1. In Moyu's menu, choose **Create topic…** and say what you want to study.
2. Moyu copies the instructions and opens the chat site. Paste them there and send.
3. Copy the chat's whole answer and paste it into Moyu.
4. Moyu checks the topic. If it finds a problem, it gives you a message to send back to the chat.

The [topic guide](docs/making-topics.md) shows every step with pictures.

## AI grading (optional)

**Moyu works without it.** Most exercises are checked by the app itself. Only written answers, where you write your own sentences, need an AI to grade them. Without AI grading, Moyu skips those.

To turn it on, open **Provider** in Moyu's menu. There are two ways.

**With a ChatGPT Plus or Pro plan:**

1. Choose **Sign in with ChatGPT** and click the button. Your browser opens: sign in there.
2. Back in Moyu, pick a model and click **Save**. Grading counts toward your plan's usage.

**With an API key**, a kind of password that lets an app use an AI service:

1. Choose **API key**, then pick a service: Google Gemini, OpenAI, Anthropic, Mistral, DeepSeek and others.
2. Click **Get a key**. Create a key on the service's site, then paste it into Moyu.
3. Pick a model with **List models** and click **Save**.
4. Click **Test connection** to check that it works.

An API key is separate from a chat account, and most services charge for use. Gemini has a free tier, but Google may use what you send there to improve its products.

Choose one of the service's best models if you can: small ones may grade unfairly. For experts: **Custom URL** takes any OpenAI-compatible service, including a model on your own computer.

## Privacy

- **Your topics, answers and progress stay on your computer**, in one folder. To see it, press **Windows + R**, paste `%APPDATA%\dev.moyusdesk.desk` and press Enter.
- **Keys and sign-ins** are kept in Windows' own credential store, not in a file.
- **No tracking.** Moyu doesn't report anything about you or how you use it.

Moyu goes online only for:

- **AI grading**, if you turned it on. For written answers (and, in some topics, short answers that Moyu doesn't recognise), it sends the AI service the exercise texts, the model answers and grading points, your answers to those exercises, and the topic's languages and level. It never sends your name, your email or your other topics.
- **Setting up AI grading**: signing in, listing the models, testing the connection.
- **Updates.** Once a week, Moyu asks GitHub if there is a newer version, and downloads it only when you click install. The request says nothing about you or your copy of Moyu, but GitHub sees your internet address, as with any download. You can turn it off in **Settings**, and Moyu never checks before telling you.

The installer also downloads Microsoft's WebView2, only on PCs that don't have it. Windows 11 and most Windows 10 PCs do.

When you make a topic, you use the chat site yourself, in your own browser. That site's privacy rules apply to what you paste there.

## How it's built

- **App:** [Tauri 2](https://tauri.app), with Rust for windows, secrets and network calls, and TypeScript, Svelte 5 and SQLite for the rest. Moyu is drawn with PixiJS 8.
- **Art from code:** every sprite is drawn by scripts in [`app/tools`](app/tools), pixel by pixel. No image is edited by hand.
- **Strict topic files:** topics come from AI chats, so a validator checks each one before it's saved, and writes the message that asks the chat to fix it.
- **Tests:** more than 1,500 automated tests, including one that checks this page's links and the button names in the topic guide.

The specs explain the choices behind it:

- [Core spec](docs/core-spec.md): topic format, exercises, grading, AI services
- [Game design](docs/game-design-spec.md): when Moyu asks, exams, stars, art rules
- [App shell](docs/app-shell.md): windows, storage, security
- [Topic creation](docs/topic-creation-prompt.md) and [grading](docs/grading-prompt.md) prompts

Built with [Claude Code](https://claude.com/claude-code). This repo starts from a longer private history, so its first commit is already a working app.

### Build it yourself

You need Windows, [Node 22](https://nodejs.org) and [Rust with Microsoft's C++ Build Tools](https://v2.tauri.app/start/prerequisites/). Then, in the `app` folder:

```
npm ci
npm test
npm run tauri dev
```

The last command builds the app, starts it, and runs until you quit Moyu.

A build of your own uses the same data folder as the installed app.

## License

[GPL-3.0](LICENSE). It covers the app and the topics that come with it. The topics you make are yours. Moyu is built with other people's free software: **Settings** → **Licenses** lists it.
