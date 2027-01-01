# Android app guide

[Bahasa Indonesia](app.md)

The GripHub Code app opens the chats that run on your server. The phone is only the screen: the agent, the files, and the API key stay on the server, and the phone connects over SSH with a key of its own.

This guide is for app 0.21.1 with `griphub` 0.19.1 on the server. It is also inside the app: **Settings > Help**, and can be read without internet.

**Contents:** [Connecting](#connecting) · [Starting work](#starting-work) · [Writing messages](#writing-messages) · [Answering permissions](#answering-permissions) · [The agent's questions](#answering-the-agents-questions) · [Automations](#automations) · [Reviewing, undo, and git](#reviewing-undo-and-git) · [Managing chats](#managing-chats) · [Backing up chats](#backing-up-chats) · [Cost and models](#cost-and-models) · [Notifications](#notifications-and-lost-signal) · [Reminders](#reminders) · [Widgets](#widgets) · [Icon](#mood-icon) · [What to turn on at the server](#what-to-turn-on-at-the-server) · [Settings](#settings) · [Example workflows](#example-workflows) · [Commands](#commands) · [Subagents and tests](#subagents-background-work-and-tests) · [Instructions and memory](#instructions-memory-skills-and-mcp) · [Web search](#web-search) · [Moving from OpenCode](#moving-from-opencode) · [Your own endpoint](#your-own-endpoint) · [Security](#security-and-privacy) · [Updating](#updating-the-app-and-the-server) · [Gestures](#gestures-and-marks) · [Common questions](#common-questions) · [Terms](#terms) · [Problems](#when-something-is-wrong)

## Connecting

You need a phone with Android 7.0 or later and an arm64 processor, and a Linux server you can reach over SSH.

1. **On the phone:** install `griphub-code.apk` from [Releases](https://github.com/seseegy/ghc/releases).
2. **On the server:** [install `griphub`](../README.md#pasang), then run:
   ```bash
   griphub login
   griphub server
   griphub hp
   ```
3. **In the app:** tap **Connect a server**, then scan the QR code. If the server is open on this same phone, copy the link and tap **Paste the code instead**.
4. **Compare the four words** on the phone and on the server. If they all match, tap **They match, connect**, then press `Y` on the server.

A code works for 10 minutes and for one phone only. One server accepts up to 10 phones.

- **Wrong address?** The default is the public IP of the server. For a domain, Tailscale, or another port: `griphub hp --alamat vps.contoh.id:2222`.
- **A second phone:** add it from **Settings > Add a device**, without opening the server.
- **A second server:** tap the server name on the home screen, then **Add a server**. All servers stay connected at the same time.

## Starting work

The home screen shows chats by their state: **Waiting for you**, **Running**, **Queued**, **Pinned**, and **Done**.

To start, choose a project folder, write what needs to be done, and send it. The folder, the model, and the permission mode are shown below the text field and can be tapped to change them.

Inside a chat, every step the agent takes is shown one by one. Tap a step to open it. **Stop** stops the agent; files that were already changed stay changed.

**Activity** is one square per day for a year: the more turns, the greener. The color levels compare with your own other days, not with a fixed limit. Tap the card to choose another measure (**Output**: files changed and commits, or **Credits**) and a project, then tap a square to see that day’s details and chats. Only chats on this server are counted, and the day changes at 00.00 Jakarta time (WIB). Needs `griphub` 0.7.0 on the server.

Nempel, the small character above the text field, changes shape with the work: a cloud while thinking, a magnifying glass while searching, paper while reading, a pencil while writing, and a gear while running commands. Its poles turn orange while the agent waits for your answer.

### Choosing a folder

The home screen offers the folders you used last. **Another folder on the server** opens the list: tap a folder to go into it, search for a name below, then tap **Use this folder**. A git folder shows its branch.

- **A folder without git** works too. Undo works there, but **Commit to git** and an automation’s own branch do not.
- **The folder is in use:** when another chat is still changing the same folder, the app tells you first, because two agents can overwrite each other. Choose **Open that chat** to continue there, or **Start anyway**.
- **Queued:** the server limits how many chats work at the same time. Any more than that wait under **Queued** and start by themselves when there is room.

### Reading the agent's answer

- **Finished steps are folded** so the answer is easy to read. **Show the steps** brings them back. How much is shown is set in **Settings > Step detail**.
- **Code** can be copied with its button, and long lines can be wrapped or scrolled.
- **GitHub links** show their title and status below the answer. Other sites are only looked up after you tap them. Turn it off in **Settings > Link previews**. Needs `griphub` 0.16.0 on the server.
- **Tables, diagrams, and formulas** are drawn in place. Tap a diagram to see it full screen, or look at its code.
- **Images from other sites** load only after you tap them, so the site does not learn that you opened it.
- **File names** in an answer can be tapped to see the file. Files that may hold secrets and files outside the project are not opened.
- **Long output** has its own search, and can be copied, quoted in a message, or shared.
- **New** marks what has never been shown on this phone, so you know where to start reading.

## Writing messages

| What you write or tap | What it does |
|---|---|
| The chips above the message box | [Follow-up suggestions](#follow-up-suggestions) once the agent finishes. Tapping one only fills the box |
| A message while the agent works | Steers the work in progress. Tap **Steer now** to queue it until the turn is over instead |
| The paperclip | Sends pictures from the gallery, the camera, or the clipboard, and any files. The app limits neither number nor size; what still limits them is space on the phone and the server, and what the model can read |
| A picture you attached | Opens it full screen to view, draw on, or delete. The cross in its corner removes it right away |
| **Draw** on that picture | Marks the part you mean with one finger. Two fingers zoom. **Done** replaces the picture in your message |
| Clipboard, stickers, or GIFs on the keyboard | Attaches the picture to the message. A GIF is sent as a still image |
| The Share button in another app | Sends text, pictures, or files to GripHub Code |
| `@` | Suggests files from the project |
| `/` | Commands, with the same names as in the terminal |
| `!command` | Runs your own command on the server, once it is [turned on](#what-to-turn-on-at-the-server). `!!command` keeps it from the agent |

Photos are made again on the phone before they are sent, so their location and camera data stay behind.

Only in the terminal: `/topup`, `/history`, `/doctor`, `/report`, `/dismiss`, `/login`, and `/logout`.

**Long-press** a message or an answer to copy it, select part of the text (and quote it in a message), or start a new chat from that point (**Fork from here**).

### Follow-up suggestions

Once the agent finishes, up to three next messages are offered as chips above the message box, such as "Fix the failing tests" or "Push to main". Those marked ✦ were written by a model; the rest come from the state of the chat, such as failing tests, changes not committed, or a turn that was stopped. Needs `griphub` 0.11.0 on the server.

- **Never sent on their own.** Tapping one fills the message box, and you can change it first.
- **They go away** as soon as you start typing, or when a new turn starts. They are not kept in the chat history or in exports.
- **Who writes them:** **Settings > Follow-up suggestions**. By default the session model writes them at the end of its answer, with no extra request. Other choices: the cheapest model that can, or one specific model, each with one request every turn, or off. This applies to every device and terminal on this server.
- **In the terminal:** the suggestion shows dimly in the empty box. `Tab` or `→` fills it in, and `Tab` again moves on to the next one.

## Example workflows

Five ways to use this app from start to finish. All of them work from the phone alone.

### Fixing a bug

1. On the home screen, choose the project folder and write the symptom, such as "The pay button does nothing in Safari". Attach a screenshot if you have one.
2. The agent reads the code, tries to repeat the problem, then changes files. Answer its permission requests when they come.
3. When it is done, the project’s tests run by themselves. The result is shown below the answer.
4. Open **Review changes**. Hold a line that is not quite right and write your direction.
5. Tap **Commit to git**, choose the files, then save.

### Large work that needs a plan

1. Tap the permission mode below the text field, then choose **Plan**.
2. Write the goal. The agent only reads, then proposes a plan.
3. Correct it until the plan fits, then approve it. Files change only after that.

### Understanding someone else's code

Write `/explain src/pay.ts`, or just ask, with `@` to name the file. Plan mode makes sure nothing changes while you ask.

### Overnight work

1. Write the message, then hold the send button and choose **Tonight**.
2. Choose **Read and test only** if nobody will be there to answer, or allow a few commands in advance.
3. Turn on **Own branch** so the result stays apart from the branch you are using.
4. Read the result from the notification in the morning.

### Trying two approaches

Long-press the message where the direction starts to differ, then choose **Fork from here**. The new chat holds everything up to that point, and the old chat does not change. There is still only one set of project files, so take turns or commit first.

## Commands

Type `/` in the text field to see the list. The names are the same as in the terminal, and most of them also have a button in the app.

### Model and permissions

| Command | What it does |
|---|---|
| `/model` | Chooses the model |
| `/thinking` | Thinking level: higher is more careful, slower, and costs more |
| `/mode` | When the agent has to ask |
| `/plan` | Reads first, changes after you approve the plan |

### Work

| Command | What it does |
|---|---|
| `/review` | Reviews the changes that are not committed, the worst first |
| `/explain` | Explains a file or a part of the code, such as `/explain src/pay.ts` |
| `/fix` | Finds the cause, then fixes it. With nothing after it: runs the project’s checks and fixes what fails |
| `/test` | Runs the project’s tests |
| `/init` | Writes `AGENTS.md`, the project rules read in every chat |
| `/agents` | Shows, continues, or stops subagents and background work |
| `/automation` | Sends a message later or on a routine |

### Changes

| Command | What it does |
|---|---|
| `/diff` | Reviews the changes in this chat |
| `/undo`, `/redo` | Puts files and chat back to before your last message, or reverses that |
| `/commit` | Choose files, review the title, then commit |

### Chats

| Command | What it does |
|---|---|
| `/new`, `/resume` | A new chat, or continue another one |
| `/fork` | Copies to a new chat and takes another direction |
| `/rename`, `/pin`, `/delete` | Names, pins, or deletes this chat |
| `/copy` | Copies the last answer. `/copy code` only its code |
| `/export` | Saves or shares the chat as Markdown |
| `/compact` | Summarizes the chat now, to make room in its context |
| `/context` | What fills the context, and the largest parts |
| `/reload` | Fetches the chat from the server again |

### Cost and knowledge

| Command | What it does |
|---|---|
| `/balance`, `/limit` | The balance and when it expires, and the daily credit limit |
| `/cost` | This chat’s credits per model |
| `/stats` | The daily activity graph |
| `/prompt` | Custom instructions for this chat |
| `/memory` | What is remembered between chats. `/memory this project uses pnpm` adds to it directly |
| `/skills`, `/mcp` | Skills and MCP servers the agent can use |
| `/settings`, `/help` | Settings, and this help |

## Answering permissions

When the agent needs permission, the card shows the whole command, its effect, the agent’s reason, and whether undo can bring things back.

- **Can be undone:** a tap is enough.
- **Cannot be undone:** the button has to be held, so it is not pressed by accident.
- **Deny and give direction:** the agent tries another way, following what you write.

When the agent asks is set in **When should the agent ask?**: Risky only (the default), Ask for all, Plan, or Bypass.

### The four modes

| Mode | When the agent asks |
|---|---|
| Risky only | Only for risky commands. Reading, changing files in the project, and commands that are clearly safe go ahead by themselves |
| Ask for all | Before every change and command |
| Plan | Changes nothing. The agent reads, then proposes a plan for you to approve |
| Bypass | Never. It has to be [allowed on the server](#what-to-turn-on-at-the-server) first |

A mode belongs to one chat and can be changed at any time, also in the middle of the work.

### What is always asked

Outside Bypass, some things are asked in every mode that may change files:

- Commands that are not recognized, and those that write outside the project folder.
- Sending something out, such as `git push` or `ssh`.
- Opening secret files such as `.env`. When the content of a file seems to hold a key, you are also asked before it is sent to the model: hidden, or sent as it is.
- Opening a site that you did not mention and that did not come up in a search.

**Always** on a card saves a rule for that command in this project only. The choice is not there for anything that cannot be undone. The list of rules can be seen and cleared with `/mode` in the terminal.

Permissions are a question before a risky action, not a security fence. A program you allow can do whatever your account may do.

## Answering the agent's questions

When it is unclear which way to go, the agent asks with options, then carries on in the same turn. This is not a permission, so it also appears in Bypass mode.

- **One question:** tap your answer. The one the agent recommends is marked, but never chosen by itself.
- **Several questions:** one per screen. Swipe sideways or tap a dot to move, then check the summary before **Send answer**.
- **Pick any number:** the options are tick boxes.
- **Write your own** is there for every question. **Do not answer** makes the agent go on with an assumption it tells you about.

A question waits until you answer it, from any phone, and the answer is kept in the chat. Needs `griphub` 0.8.0 on the server.

## Automations

Hold the send button to open **Send later**: in 1 hour, tonight, tomorrow morning, or after the daily limit resets. **Another time or a routine** lets you pick a date and time, or repeat it: every few minutes or hours, every day, on workdays, or on several days and times at once. All times are Jakarta time.

From inside a chat, the message goes to that chat. From the home screen, it starts a new chat in the chosen folder, every time. The server runs it, so the phone can be off. The message is marked **Automation** in the chat.

| Choice | What it does |
|---|---|
| Credit limit per run | Required, 10 by default. The agent stops as soon as it is reached. On your own endpoint: working time, 30 minutes by default |
| Done by | The main agent, or one subagent you choose. The subagent works within its own commands, folders, and limits, and the main agent only sums up the result |
| Only when | One command runs first without the agent, and the agent only wakes up when that command fails, succeeds, or its output changes |
| Credit limit per day | For routines, may stay empty. Required for an interval. Once reached, the automation rests until tomorrow |
| Permissions | **Ask** (the default), **Read and test only**, or **Bypass** for this automation only. The chat’s mode does not carry over. Certain commands can be allowed in advance |
| When it needs permission and you are away | **Refuse that step and go on** (the default for routines), or **Wait for me** (the default when sent once) |
| Own branch | The result is on a branch named `jadwal/name-date`. Nothing is committed automatically. It starts from the branch you are using, not from another automation’s result |
| When the agent asks | Wait for you, or use the recommended option after some minutes |
| When the server was off at that time | A one-time message runs once the server is up, a routine is skipped. Can be changed |

- **Needs permission, refused:** that step is skipped, the rest still gets done, and what was skipped is listed in the result. The **Allow** button there allows it from the next run.
- **Folder content you have not approved,** such as the project's skills or subagents, is not used by an automation that refuses. That is listed in the result too.
- **An MCP server that does not answer for 1 hour** is skipped, you are told, and the next runs go on. Ordinary chats have no such limit.
- **Needs permission, waiting:** at most 12 hours, then the step is skipped. Other automations keep running meanwhile, except in the same folder when either uses **Own branch**.
- **One folder is worked on by one automation at a time.** Another one in the same folder waits for the running one to finish, then starts by itself.
- **A running chat is not interrupted.** The message waits for that turn to end. A chat that is open in the terminal is waited for until it is closed.
- **Three failures in a row:** the automation is paused, and the app tells you.
- **The list** is in **Chat info > Automations** for one chat, and **Settings > Automations** for all of them. The switch pauses. A tap opens the details: the last 20 runs with their credits and duration, **Run now**, and **Edit**.
- **You are told the result** even after the app is closed. Android may delay it until the phone is used again. Phones that restrict background apps can hold it back; check in **Help > Check for problems**.

### The agent proposes an automation

Just ask in the chat, for example "check the tests every half hour, fix them when they fail". The agent prepares the automation on one card: when it runs, its task, its command, its permissions, and the most it can cost in a day.

- **Turn on** saves it. Nothing runs without that tap, in Bypass mode too.
- **Change** sends your direction, and the agent proposes it again.
- The agent cannot choose Bypass for an automation, and an automation cannot create another one.

Proposals and choosing a subagent need `griphub` 0.19.0 on the server.

### Saving credits with a command

Something you check many times does not have to wake the agent every time. For example: run `npm test` every 30 minutes, and wake the agent only when it fails. The check uses no credits, and the agent reads its output when it wakes up.

**Command only** does not use the agent at all, for example `npm audit` every morning. Choose when to be told: when it fails, when its output changes, or every time. The result is in that automation's history, and can be tapped.

- **Approved once.** Before saving, the command and its folder are shown for you to approve. If the command is edited, you are asked again.
- **A changed script is stopped.** If the project script it runs differs from what you approved, the automation stops until you tap **Approve again**.
- **Not every command can.** One that has to be asked about every time, such as deleting files or reading a secret file, is refused. Others run exactly as you approved them, `git push` included, so read the command first.
- **At most 1 hour** per run, and at most two commands at once. A longer one is stopped and counts as failed.
- **The shortest interval is 5 minutes.** While the app is closed, it asks the server for results at most every 30 minutes to save battery.

Attachments cannot be scheduled yet. Needs `griphub` 0.9.0 on the server. The daily limit, history, **Run now**, and the choice for permissions need 0.13.0. Intervals, several days and times, and commands need 0.14.0.

## Reviewing, undo, and git

- **Review changes** opens the changes file by file. Hold a line to give directions about that line, or undo just one file.
- **Undo to here** is in the long-press menu of your message. The list of files is shown first; then choose files, chat, or both. `/redo` reverses it. For a task you gave a subagent directly, long-press its report.
- **Commit to git** shows the files that changed. Choose the files, write a title or tap **Write a title**, then save. Files that may hold secrets are marked. The app never runs `git push`.

Installed packages, build folders, databases, commits, and anything already sent out do not come back with undo.

## Subagents, background work, and tests

**Subagents** do small tasks in a separate conversation, such as searching many files, so the context of the main chat does not fill up. At most ten run at the same time in the same folder, each limited to 30 minutes and 10 credits every time it works. Their credits count toward this chat.

**Background work** is a long command that runs while the agent carries on, such as a development server or a build. At most five per chat, for up to 60 minutes. The agent is told when it finishes.

- **Seeing them:** tap the **in background** chip above the message box, or use `/agents`. It shows the task, its steps, and its report.
- **Stopping them:** from the same screen. **Ask for a report now** makes a subagent report what it has so far without waiting for the end.
- **Messaging one while it works:** open the subagent and write in the box at the bottom. It reads the message before its next step.
- **Follow-ups:** write in the same box after it finishes. It continues its own conversation, so it still remembers what it read, and its report is passed on to the main agent.
- **In the background:** the agent can put read-only subagents in the background and carry on. Reports that arrive close together are merged into one card; tap a row to open it.
- **Cut off:** if the server stops midway, the subagent is marked as cut off and is not repeated by itself. Tap **Continue** to resume it.
- **Your own subagents:** tap **Manage subagents** on the same screen, or **Settings > Subagent**. Say when to use it and how it works, then pick the model, commands, folders, and limits. It can only narrow what the chat allows. Ones from a project folder are used after you approve them.
- **Giving a task directly:** tap a subagent in **Manage subagents** and write the task. The **Reviewer** needs no task: it checks the uncommitted changes, and only reads.
- **Undo** covers changes from follow-ups, but not those made by background work.

Subagent conversations are stored on the server with their chat, are included in backups, and are deleted with the chat. Messages, follow-ups, and **Continue** need `griphub` 0.17.0 on the server; your own subagents and the Reviewer need 0.18.0.

**Project tests** run by themselves after the agent changes code, when the command is recognized. If they fail, the agent tries to fix it for up to three rounds. Tests that the agent removed, skipped, or weakened are mentioned in the result.

- **Running them yourself:** `/test`. The first time in a folder needs your permission.
- **Still failing:** tap **Ask the agent to fix it**.
- **The command is not recognized:** set `testCommand` in `.griphub-code/settings.json` in that project.

## Managing chats

Long-press a chat on the home screen, or open the **⋯** menu inside a chat, to rename, pin, mute, archive, fork, or delete it. Several chats can be selected at once from the home screen.

- **Search** finds chats by title or folder. Archived chats are there too, under **Archive**.
- **Media** gathers every image, file, and link in one chat. Long-press an item to jump to its message, share it, or save it. Needs `griphub` 0.15.0 on the server
- **Chat info** shows what fills the context, credits per model, the chat limit, [automations](#automations), custom instructions, memory, skills, and MCP servers. Exporting a chat to Markdown is there too.
- **Deleting a chat applies everywhere**, including the server and the terminal. Project files do not change.
- **One chat, one place.** A chat that is open in the terminal can only be read on the phone. Close it in the terminal to continue it here.

## Instructions, memory, skills, and MCP

Four ways to let the agent know more without repeating yourself. All of them are in **Chat info**.

| Which one | Applies to | When to use it |
|---|---|---|
| `AGENTS.md` in the project folder | Every chat in that project, for everyone who uses the repo | How to install and test, and code habits. Make it with `/init` |
| Custom instructions | One chat | A style or a role, such as "answer briefly and use pnpm" |
| Memory | One project, or all projects on this server | Short facts you keep repeating |
| Skills | When they fit the work | Longer, ready-made guides |

- **Memory** is suggested by the agent and saved only after you approve it. Add your own with `/memory`, and choose **For this project** or **For all**. It is kept on the server, outside the repo, and secrets that are recognized are refused.
- **Skills** are installed on the server with `griphub skill add owner/repo/folder`. The agent reads them by itself when needed.
- **MCP servers** give the agent extra tools, such as documentation or a database. Add them on the server with `griphub mcp add`. From the phone you can see their tools, reconnect them, or turn them off for one chat. Every MCP tool asks first.

Skills, settings, and MCP servers that come with a repo are used only after you trust its folder, and are asked about again when they change.

## Web search

The agent searches the web when it needs facts that may change, such as the latest version of a package or the meaning of an error, then opens the pages. It names its sources in the answer. You can also ask for it: "check the web for the latest version of Flutter".

- **By default** every search uses one request to a model with search built in, so it uses credits.
- **With SearXNG** searches go to your own search service, without an extra model request. It is also the way to search on [your own endpoint](#your-own-endpoint) when its models cannot.
- One turn is limited to 100 searches. A query that seems to hold a key or a password is refused before it is sent.
- Pages and search results are treated as data, not as orders. That lowers, but does not remove, the risk of a page that tries to direct the agent.

### Using SearXNG

It needs `griphub` 0.12.0 on the server, and a SearXNG that this server can reach.

1. In SearXNG, turn on the JSON format: add `json` to `search.formats` in `settings.yml`, then restart it. The default is HTML only, and without this a search fails with status 403.
2. In the server’s terminal, open `griphub`, type `/settings`, then fill in **SearXNG search service** with its address, such as `http://127.0.0.1:8888`.
3. Open a new chat from the phone and ask the agent to search for something.

The address applies to chats opened after that. Leave it empty to go back to the search built into the model. Project files cannot change this address.

## Backing up chats

Chats, memory, and settings live on the server, so you back them up from a terminal there. The **Chat backup** reminder shows after 30 days without a backup, if there are new chats since then.

- **Once:** `griphub backup` makes one file in the home folder. Add `--encrypt` to lock it with a passphrase.
- **Every day:** `griphub backup --github --daily` saves it to a private GitHub repo, always locked.
- **Restoring:** `griphub restore`, on the same machine or a new one.

Details are in the [backup guide](cadangan.md). Settings and drafts on this phone are saved separately in **Settings > App backup**.

## Moving from OpenCode

`griphub import opencode` copies OpenCode chats into GripHub Code chats. Run it on the server; a few seconds later the chat shows up on the phone’s home screen and can be continued there. It needs `griphub` 0.12.0 on the server and OpenCode 2.

| In the server’s terminal | What it does |
|---|---|
| `griphub import opencode` | Lets you choose a session from a list |
| `griphub import opencode <id>` | Imports the session with that id |
| `griphub import opencode --file session.json` | Imports the result of `opencode session export`, also from another machine |

- **What comes along:** messages, answers, thinking, steps with their results, images, the title, and summaries of long chats. For files other than images only the type is mentioned.
- **What does not:** undo points, and the cost in OpenCode. The credits of the chat start from zero.
- **Folder:** the one of the original session. If the server does not have it, the folder where you run the command is used. Name another with `--cwd /folder/project`.
- **Model:** the chat continues with the model you choose here, not the old one.
- **Check first** with `--dry-run`. Trim a very long chat with `--last 50` or `--max-tool-output 20`.
- **Nothing is overwritten:** a session that was already imported is refused. Delete the chat first to do it again.

The original chat in OpenCode does not change. If it holds keys or passwords, you are told during the import.

## Cost and models

- Tap the balance on the home screen to see the credits left, when they expire, and the daily limit.
- The limit of one chat is in **Chat info**. The default is 50 credits. Raising it or turning it off needs the phone’s screen lock.
- Below every answer are the length of the turn, how fast the model wrote (`tok/s`), the credits, and the model. `tok/s` counts output tokens only while the model is writing, without waiting, tools, or thinking that the provider reports separately. When it cannot be measured, for example because the answer arrived all at once or was stopped, it is not shown. It needs `griphub` 0.5.3 on the server.
- The model screen can be sorted by cheapest, fastest, most popular, or largest context, and models can be marked as favorites. **Smart** picks the cheapest one that can do the job.

Top up in the GripHub portal, or with `/topup` in the terminal.

### How the cost is counted

- Every request is charged the larger of its token price and that model’s minimum, then your account tier’s discount is taken off.
- A number with `~` is still an estimate. Without `~` it comes from the router’s own records.
- The agent asks when a chat reaches 90% of its limit, and stops at the limit. One request that was already sent can go slightly over.
- A long chat carries its old content in every request. It is summarized by itself once its context is full, or right away with `/compact`.

### Saving credits

- **Let Smart choose.** It moves to a stronger model only when the cheap one fails. The reason for its last choice is in **Chat info**.
- **Lower the thinking level** for simple work, such as changing text.
- **Start a new chat** for different work instead of continuing an old one that has grown long.
- **Name the file** with `@`, so the agent does not have to look for it.
- **Set a daily limit** from the balance screen. It applies to every chat on this server.
- **Ask when a turn gets costly** on the same screen stops the agent and asks when one turn costs far more than usual. It can be turned off.

## Your own endpoint

The server can use another OpenAI-compatible API, such as OpenRouter, LiteLLM, or Ollama, instead of GripHub Router. Set it in the server’s terminal with `/settings`, under **Custom API endpoint**. Its key is kept apart and is never sent to GripHub.

What is different in the app:

- **No balance or credits.** The balance, credit limits, and the credits widget do not apply. Your provider bills you.
- **Automations** are limited by working time, 30 minutes by default, instead of credits.
- **The model list** comes from your provider. Abilities the provider does not mention are shown as "unknown", and the model can still be tried.
- **Web search** works only when a model has it built in, or when you set up [SearXNG](#web-search).

## Notifications and lost signal

Notifications come over the connection to your own server, without Google. The app tells you when the agent waits for permission, is done, or has failed. A permission that only needs a tap can be answered from the notification, once the phone is unlocked.

On the lock screen, and with app lock on, a notification only says the state, without the chat's content: **Finished**, **Stopped before it finished**, **The agent asks**, or **The agent is waiting for your answer**. A chat you stop yourself is not announced. If a reply from a notification does not reach the server, the notification says so and your text waits in that chat's message box.

While a chat is working, Android shows one permanent notification, a sign that the connection is being kept. That ends after 10 minutes of waiting for your answer, or 15 minutes without reaching the server. When nothing is working, the connection closes 60 seconds after you leave the app. When there are [automations](#automations), Android wakes the app briefly after their time.

**Signal lost?** The agent keeps working, chats you opened can still be read, and your message waits on the phone and is sent once when the connection is back.

### Hyper Island (Xiaomi, Redmi, POCO)

On HyperOS, the agent’s work also shows around the front camera. Nempel changes shape with the work, and the card opens when you touch and hold it.

- A command can be allowed from the island only when all of it is visible on the card. A long one can only be refused or opened. While the phone is locked, allowing is refused.
- With the app lock on, the island does not mention what the chat is about and cannot answer.
- Try it in Settings, Hyper Island, Try it now. It can be turned off there too.
- HyperOS limits focus notifications to certain apps. If the island does not show, notifications still arrive as usual; check the focus notification permission in the phone’s settings.

## Reminders

A reminder is always about one thing you can act on, and tapping it opens the right place. Choose the ones you want in **Settings > Notifications**. Needs `griphub` 0.10.0 on the server.

| Group | What it covers |
|---|---|
| Work reminders | A permission left for 30 minutes, a large automation about to start, quota that is back, credits running low, changes not committed, your last work, and your own reminders |
| Healthy breaks | 90 minutes of work without a break, an agent working for more than 10 minutes, and working past midnight |
| Security and upkeep | Keys you pasted in a chat, server problems, backups, new versions, and a cheaper model |
| Weekly recap | Monday at 08:00 Jakarta time |

- **On from the start:** permissions, large automations, your own reminders, keys, and server problems. You turn on the rest.
- **Remind me:** hold a chat or open its menu, then choose **Remind me**. You can also ask the agent, for example "remind me tomorrow at 9 to check the PR", then approve the card. A reminder does not start the agent or use credits.
- **Quiet hours:** 22:00 to 07:00 Jakarta time, and you can change them. Only permissions and questions from running work still show; the others wait until the hours end.
- **Never in a row:** those that are not urgent show at most once a day, healthy breaks at most twice. Every notification has **Snooze 1 hour** and **Do not remind me again** buttons.
- **App lock:** when it is on, reminders do not mention any title, project, or content. The key you pasted is never shown.
- **May be late:** everything is worked out on this phone without a third-party service, so the notification says when it happened. Those whose time you picked yourself use Android’s exact alarms.

## Widgets

Add them from **Settings > Widgets**: tap **Add**, then accept Android’s question. If your home screen does not accept it, long-press the home screen, choose **Widgets**, then find GripHub Code.

| Widget | What it shows |
|---|---|
| Active chats | What is waiting and what is running. Made larger, the list scrolls |
| Waiting for permission | The request that has waited longest. **Deny** right here; **View & allow** opens the app |
| Quick message | A message box for one project. Can be added several times, one per project |
| Follow one chat | Steps, model, and credits of the chat you choose. Needs `griphub` 0.7.1 on the server; below that, only the latest step |
| Nempel | Types while the agent works, waves when something is waiting, sleeps when all is quiet, sad when offline |
| Activity | One square per day, the same as on the app’s home screen |
| Credits and limit | Credits left and today’s use. Not available on your own endpoint |
| Servers | Connected or not, for every server |
| Project shortcuts | A new chat in one folder: the ones used most, or the ones you choose |

- **Changing the choice:** long-press the widget, then tap the settings icon. On Android 11 and below, remove it and add it again.
- **Freshness:** it keeps up while the app is open or a chat is working. Anything older than 5 minutes shows its time, and the refresh button updates it.
- **App lock:** when on, widgets show only counts and states. Titles, projects, and requests are hidden, and denying goes through the app too.
- **Color:** GripHub colors, or your phone’s colors on Android 12 and up.

## Mood icon

Nempel on the app icon can change with the last day you worked with the agent. It is off from the start; turn it on in **Settings > Mood icon**, after previewing the four looks.

| Look | When |
|---|---|
| Lively | A turn finished today |
| Droopy | The last turn was yesterday |
| Sleepy | 2 to 6 days ago |
| Passed out | 7 days ago or more |

- **When it changes:** about three minutes after you leave the app, never while the app is open or the agent is working. The app may drop out of your recent apps at that moment; your chats and drafts stay.
- **How often:** at most once worse and once better in a day. Days follow Jakarta time, the same as the activity graph, and turns from the terminal count too.
- **Without a connection:** before the icon gets worse, the app asks the server. With no answer, it allows one extra day.
- **Turning it off** brings the Lively icon back after you leave the app. The app is always called GripHub Code.

## What to turn on at the server

Two things are off from the start, and the phone cannot turn them on by itself:

| In the server’s terminal | What it allows |
|---|---|
| `griphub server atur perintah nyala` | `!command` from the phone. It runs as your account, without the sandbox; you still hold a button to approve every command |
| `griphub server atur bypass nyala` | Bypass mode: the agent does not ask at all. Chosen per chat, with a warning and the phone’s screen lock |

Replace `nyala` with `mati` to take it back; it applies right away. Before turning them on, turn on the **App lock**, because anyone holding your unlocked phone could use them. The details are in [security limits](keamanan.md#layanan-dan-hp).

## Settings

| Setting | What it holds |
|---|---|
| Theme, Language | Follow the phone, or choose yourself |
| Mood icon | [Nempel on the app icon](#mood-icon) changes with how long ago you last worked |
| Reduce motion | Transitions become a short fade, and Nempel stays still |
| Activity card on the home screen | Can be turned off. The graph stays available with `/stats` |
| Step detail | Brief, Medium (the default), or Full |
| Follow-up suggestions | Who writes the [next-message suggestions](#follow-up-suggestions), or off |
| Automations | All [automations](#automations) on this server |
| Notifications | News from chats, kinds of [reminders](#reminders), and quiet hours |
| Widgets | Adds the [nine widgets](#widgets) to the phone’s home screen, and sets their color |
| App lock | Asks for your fingerprint or phone PIN on open. Notifications also leave out what the chat is about |
| Storage | Clears the copies of chats on the phone. The chats stay on the server |
| App backup | Saves the settings and drafts on this phone to a file, and restores them. [What is included](cadangan.md#app-android) |
| Help | This guide, what icons and gestures mean, a problem check, and asking the agent about the app |
| What’s new | Version notes, and the check for a new version: once a day at GitHub, and it can be turned off. The app never installs anything by itself |

## Security and privacy

| What is stored | Where |
|---|---|
| Chats, project files, memory, agent settings | On your server |
| The API key | On your server. The phone never receives it |
| The phone’s SSH key | On the phone, never part of any backup |
| Copies of chats you opened | On the phone, up to 50 MB. Clear them in **Settings > Storage** |
| Pictures and files you send | On the server, for seven days at most |

- **What the model reads:** your messages, instructions, and the files the agent opens are sent to GripHub Router and the model’s provider, or to the endpoint you set up.
- **There is no usage tracking.** Notifications and reminders do not go through a third party either.
- **The phone’s key is restricted:** over SSH it can only open the griphub service, not a terminal, and it cannot copy files or forward ports.
- **A connected phone can direct the agent and approve permissions,** so guard it like an open terminal. Turn on the **App lock**.
- **Exporting a chat** hides what looks like a secret. It goes by shape, so read it again before you share it.

The full details are in the [security notes](keamanan.md) and [privacy](privasi.md).

## Updating the app and the server

The app and `griphub` on the server are updated separately. They still understand each other when their versions differ, but new features often need both. **Check for problems** shows the recommended version.

1. **The server first:** run `griphub update`. Chats, memory, and settings are saved automatically before it starts. The service waits until all chats are quiet, then changes version, and the app reconnects by itself.
2. **Then the app:** download the latest APK and install it over the old one. Chats, drafts, server connections, and widgets stay.

- **Trouble with the new version?** `griphub server kembali` puts the service back on the previous one.
- **Data from before the update:** `griphub restore --last`.
- **Being told:** the app checks for a new version once a day. Installing it is always up to you.

## Gestures and marks

| Gesture | What it does |
|---|---|
| Long-press a message or an answer | Copy, select text, quote, fork, or undo to that point |
| Long-press a chat on the home screen | Rename, pin, archive, delete, or select several |
| Pull a list down | Fetches the latest from the server |
| Slide a panel down | Closes a menu. A question from the agent only folds and keeps waiting |
| Hold a button on a card | Approves something that cannot be undone |
| Hold the send button | Sends the message later or on a routine |
| Hold a changed line | Gives directions about that line |

Colors mean the same everywhere: orange is waiting for you, green is done or connected, and red is failed, deleting, or Bypass. What each icon means is in **Help > Gestures, icons, and commands**.

## Common questions

**Does the agent stop when the phone is off or the app is closed?**
No. The agent runs on the server. The phone only has to be on when you want to look or answer.

**Can one chat be open on two phones?**
Yes. Both see the same content, and the first answer counts.

**Can I continue a terminal chat on the phone, or the other way round?**
Yes, one place at a time. Close it in the terminal, then continue on the phone. In the terminal, `griphub -r` lists the chats of the project, including those started from the phone.

**Does the server need another open port?**
No. The app only uses the SSH that is already there.

**Does the app run `git push`?**
Not from its buttons. The agent can do it when you ask, after you approve its card.

**Why does my message say "Sent once connected"?**
The phone is not connected. The message is kept on the phone and sent exactly once when the signal is back, even if the app was closed in between.

**Why is there an old message in the box on the home screen?**
Versions of the app before 0.13.0 sometimes left a message behind that could never be sent. Its text is brought back so you can send it again or delete it.

**What is the difference between steering and queueing?**
The agent reads a steering message at its next step, and it can change the work in progress. A queued one is read only after the turn is over.

**Can I use it without a server?**
No. The agent needs a Linux machine that the phone can reach over SSH.

**Is there an iPhone version?**
Not yet.

## Terms

| Term | What it means |
|---|---|
| Agent | The program on the server that reads code, changes files, and runs commands with the help of a model |
| Turn | One message of yours and everything the agent does until it answers |
| Context | Everything taken to the model with each request: messages, answers, and the files that were opened |
| Token | A piece of a word that models count in. Prices and context use this unit |
| Smart | The automatic choice: the cheapest model that can do the job for each message |
| Fork | A new chat that copies an old one up to a point |
| Sandbox | A closed space for the agent’s commands on the server, so they do not touch what is outside the project |
| Service | `griphub server`, which keeps chats running and accepts connections from the phone |

## When something is wrong

Start with **Settings > Help > Check for problems**. The app checks the connection, the `griphub` version, the service on the server, the notification permission, and the battery one by one, then says what needs fixing. The result can be copied as a report, without server addresses, keys, or chat contents.

| What you see | What you can do |
|---|---|
| The server cannot be reached | Check its address and SSH port, and the server’s firewall. Try again with `griphub hp --alamat …` |
| This code is no longer valid | Run `griphub hp` again. A code works for 10 minutes |
| The four words differ | Do not go on. Press `T` on the server, then make a new code |
| griphub is not running on the server | `griphub server`, then `griphub server log` if it still fails |
| griphub on the server needs an update | `griphub update` on the server. The app still works, but some features wait for it |
| The GripHub account has to sign in again | `griphub login` on the server, then send the message again |
| The server’s identity changed | Go on only if you yourself just reinstalled that server |
| Cut off in the middle of a turn | Files that were changed stay changed, and nothing is repeated by itself. Tap **Continue** |
| This folder is in use | Another chat is still changing the same folder. Open that chat, or tap **Start anyway** |
| Open in a terminal | Close the chat in the terminal, or copy it to a new chat on the phone |
| A web search fails with status 403 | The JSON format is not on in SearXNG yet. See [Web search](#web-search) |
| Notifications arrive late | Allow unrestricted battery use for this app in Android’s settings |
| The message was not sent | Read the reason on the card. The text goes back to the message box, so it can be sent again right away |
| The APK cannot be installed over the old one | An APK from before 24 December 2026 uses another key. Remove the old one first, then connect again |

**Lost phone:** run `griphub perangkat` on the server to see the list, then `griphub perangkat cabut <name>`. Its connection ends right away. If the app used several servers, remove it on each of them.

Errors in the app are kept in **Settings > Error notes** and are not sent anywhere. Read them before you copy them into an [Issue](https://github.com/seseegy/ghc/issues).
