# Android app guide

[Bahasa Indonesia](app.md)

The GripHub Code app opens the chats that run on your server. The phone is only the screen: the agent, the files, and the API key stay on the server, and the phone connects over SSH with a key of its own.

This guide is for app 0.12.0 with `griphub` 0.11.1 on the server. It is also inside the app: **Settings > Help**, and can be read without internet.

**Contents:** [Connecting](#connecting) · [Starting work](#starting-work) · [Writing messages](#writing-messages) · [Answering permissions](#answering-permissions) · [The agent's questions](#answering-the-agents-questions) · [Scheduled messages](#scheduled-messages) · [Reviewing, undo, and git](#reviewing-undo-and-git) · [Managing chats](#managing-chats) · [Backing up chats](#backing-up-chats) · [Cost and models](#cost-and-models) · [Notifications](#notifications-and-lost-signal) · [Reminders](#reminders) · [Widgets](#widgets) · [Icon](#mood-icon) · [What to turn on at the server](#what-to-turn-on-at-the-server) · [Settings](#settings) · [Problems](#when-something-is-wrong)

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

## Writing messages

| What you write or tap | What it does |
|---|---|
| The chips above the message box | [Follow-up suggestions](#follow-up-suggestions) once the agent finishes. Tapping one only fills the box |
| A message while the agent works | Steers the work in progress. Tap **Steer now** to queue it until the turn is over instead |
| The paperclip | Sends pictures from the gallery, the camera, or the clipboard, and files up to 10 MB. At most 8 per message |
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

## Answering permissions

When the agent needs permission, the card shows the whole command, its effect, the agent’s reason, and whether undo can bring things back.

- **Can be undone:** a tap is enough.
- **Cannot be undone:** the button has to be held, so it is not pressed by accident.
- **Deny and give direction:** the agent tries another way, following what you write.

When the agent asks is set in **When should the agent ask?**: Risky only (the default), Ask for all, Plan, or Bypass.

## Answering the agent's questions

When it is unclear which way to go, the agent asks with options, then carries on in the same turn. This is not a permission, so it also appears in Bypass mode.

- **One question:** tap your answer. The one the agent recommends is marked, but never chosen by itself.
- **Several questions:** one per screen. Swipe sideways or tap a dot to move, then check the summary before **Send answer**.
- **Pick any number:** the options are tick boxes.
- **Write your own** is there for every question. **Do not answer** makes the agent go on with an assumption it tells you about.

A question waits until you answer it, from any phone, and the answer is kept in the chat. Needs `griphub` 0.8.0 on the server.

## Scheduled messages

Hold the send button to open **Send later**: in 1 hour, tonight, tomorrow morning, or after the daily limit resets. **Another time or a routine** lets you pick a date and time, or repeat it every day, on workdays, or every week. All times are Jakarta time.

From inside a chat, the message goes to that chat. From the home screen, it starts a new chat in the chosen folder, every time. The server runs it, so the phone can be off. The message is marked **Sent on schedule** in the chat.

| Choice | What it does |
|---|---|
| Credit limit per run | Required, 10 by default. The agent stops as soon as it is reached. On your own endpoint: working time, 30 minutes by default |
| Permissions | **Ask** (the default), **Read and test only**, or **Bypass** for this schedule only. The chat’s mode does not carry over. Certain commands can be allowed in advance |
| Own branch | The result is on a branch named `jadwal/name-date`. Nothing is committed automatically |
| When the agent asks | Wait for you, or use the recommended option after some minutes |
| When the server was off at that time | A one-time message runs once the server is up, a routine is skipped. Can be changed |

- **Needs permission:** the work stops at that point and waits for your answer, without a time limit.
- **A running chat is not interrupted.** The message waits for that turn to end. A chat that is open in the terminal is waited for until it is closed.
- **Three failures in a row:** the schedule is paused, and the app tells you.
- **The list** is in **Chat info > Schedules** for one chat, and **Settings > Schedules** for all of them. The switch pauses, and a tap opens the settings and the last result.
- **You are told the result** even after the app is closed. Android may delay it until the phone is used again. Phones that restrict background apps can hold it back; check in **Help > Check for problems**.

Attachments cannot be scheduled yet. Needs `griphub` 0.9.0 on the server.

## Reviewing, undo, and git

- **Review changes** opens the changes file by file. Hold a line to give directions about that line, or undo just one file.
- **Undo to here** is in the long-press menu of your message. The list of files is shown first; then choose files, chat, or both. `/redo` reverses it.
- **Commit to git** shows the files that changed. Choose the files, write a title or tap **Write a title**, then save. Files that may hold secrets are marked. The app never runs `git push`.

Installed packages, build folders, databases, commits, and anything already sent out do not come back with undo.

## Managing chats

Long-press a chat on the home screen, or open the **⋯** menu inside a chat, to rename, pin, mute, archive, fork, or delete it. Several chats can be selected at once from the home screen.

- **Search** finds chats by title or folder. Archived chats are there too, under **Archive**.
- **Chat info** shows what fills the context, credits per model, the chat limit, [schedules](#scheduled-messages), custom instructions, memory, skills, and MCP servers. Exporting a chat to Markdown is there too.
- **Deleting a chat applies everywhere**, including the server and the terminal. Project files do not change.
- **One chat, one place.** A chat that is open in the terminal can only be read on the phone. Close it in the terminal to continue it here.

## Backing up chats

Chats, memory, and settings live on the server, so you back them up from a terminal there. The **Chat backup** reminder shows after 30 days without a backup, if there are new chats since then.

- **Once:** `griphub backup` makes one file in the home folder. Add `--encrypt` to lock it with a passphrase.
- **Every day:** `griphub backup --github --daily` saves it to a private GitHub repo, always locked.
- **Restoring:** `griphub restore`, on the same machine or a new one.

Details are in the [backup guide](cadangan.md). Settings and drafts on this phone are saved separately in **Settings > App backup**.

## Cost and models

- Tap the balance on the home screen to see the credits left, when they expire, and the daily limit.
- The limit of one chat is in **Chat info**. The default is 50 credits. Raising it or turning it off needs the phone’s screen lock.
- Below every answer are the length of the turn, how fast the model wrote (`tok/s`), the credits, and the model. `tok/s` counts output tokens only while the model is writing, without waiting, tools, or thinking that the provider reports separately. When it cannot be measured, for example because the answer arrived all at once or was stopped, it is not shown. It needs `griphub` 0.5.3 on the server.
- The model screen can be sorted by cheapest, fastest, most popular, or largest context, and models can be marked as favorites. **Smart** picks the cheapest one that can do the job.

Top up in the GripHub portal, or with `/topup` in the terminal.

## Notifications and lost signal

Notifications come over the connection to your own server, without Google. The app tells you when the agent waits for permission, is done, or has failed. A permission that only needs a tap can be answered from the notification, once the phone is unlocked.

While a chat is working, Android shows one permanent notification, a sign that the connection is being kept. That ends after 10 minutes of waiting for your answer, or 15 minutes without reaching the server. When nothing is working, the connection closes 60 seconds after you leave the app. When there are [scheduled messages](#scheduled-messages), Android wakes the app briefly after their time.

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
| Work reminders | A permission left for 30 minutes, a large schedule about to start, quota that is back, credits running low, changes not committed, your last work, and your own reminders |
| Healthy breaks | 90 minutes of work without a break, an agent working for more than 10 minutes, and working past midnight |
| Security and upkeep | Keys you pasted in a chat, server problems, backups, new versions, and a cheaper model |
| Weekly recap | Monday at 08:00 Jakarta time |

- **On from the start:** permissions, large schedules, your own reminders, keys, and server problems. You turn on the rest.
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
| Schedules | All [scheduled messages](#scheduled-messages) on this server |
| Notifications | News from chats, kinds of [reminders](#reminders), and quiet hours |
| Widgets | Adds the [nine widgets](#widgets) to the phone’s home screen, and sets their color |
| App lock | Asks for your fingerprint or phone PIN on open. Notifications also leave out what the chat is about |
| Storage | Clears the copies of chats on the phone. The chats stay on the server |
| App backup | Saves the settings and drafts on this phone to a file, and restores them. [What is included](cadangan.md#app-android) |
| Help | This guide, what icons and gestures mean, a problem check, and asking the agent about the app |
| What’s new | Version notes, and the check for a new version: once a day at GitHub, and it can be turned off. The app never installs anything by itself |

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
| The APK cannot be installed over the old one | An APK from before 24 December 2026 uses another key. Remove the old one first, then connect again |

**Lost phone:** run `griphub perangkat` on the server to see the list, then `griphub perangkat cabut <name>`. Its connection ends right away. If the app used several servers, remove it on each of them.

Errors in the app are kept in **Settings > Error notes** and are not sent anywhere. Read them before you copy them into an [Issue](https://github.com/seseegy/ghc/issues).
