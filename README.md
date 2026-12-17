<img src="assets/bloop-icon.svg" width="64" height="64" alt="">

# Bloop

A Chrome extension that pops YouTube comments onto the video at the moment they talk about, in thought bubbles with a bloop sound.

![Comments popping up over a video as thought bubbles](assets/readme/demo.gif)

The demo uses a mock video and made-up comments.

## Install

1. Download `bloop-<version>-chrome.zip` from the [latest release](https://github.com/bentbrain/bloop/releases/latest).
2. Unzip it into a folder you'll keep. Chrome loads the extension from that folder each time it starts.
3. Open `chrome://extensions` and turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder, the one that contains `manifest.json`.
5. Open a video on a YouTube watch page (`youtube.com/watch`). Bubbles start appearing once the comments load, usually within a few seconds.

Pin Bloop from the puzzle-piece menu to reach its settings.

To update, download the new zip, replace the folder's contents, and press the reload arrow on Bloop's card in `chrome://extensions`.

### Build from source

You need Node.js 22 or later and pnpm.

```sh
git clone https://github.com/bentbrain/bloop.git
cd bloop
pnpm install
pnpm build
```

Then load `.output/chrome-mv3` with **Load unpacked** as above. `pnpm zip` builds the same zip that the releases ship.

## Settings

<img src="assets/readme/popup.png" width="300" alt="The Bloop settings popup">

- **Show pop-ups** turns the bubbles on or off.
- **Bloop sound** plays a short pop with each bubble. Chrome keeps it silent until you've clicked somewhere on the page.
- **How busy** sets how many bubbles share the screen: one, two or three.
- **Time on screen** sets how long a bubble stays up. Longer comments stay a little longer.
- **Comments to read** sets roughly how many top-level comments Bloop reads, from about 20 to 1,000. Bloop reads them in YouTube's Top comments order and skips replies. More comments find more moments but take longer to load.
- **Live chat replay** adds chat messages on past livestreams and premieres.
- **Place untimed comments** chooses how comments without a timestamp get placed: Off, Keywords or On-device AI.

## Bubbles

Point at a comment bubble to keep it on screen. Comment bubbles have two buttons:

- **Like** likes the comment from your YouTube account and shows its like count. Press it again to remove the like. It appears when you're signed in to YouTube.
- **Open** opens the comment on YouTube in a new tab, pinned to the top of the comments, and pauses the video you're watching.

Chat bubbles have neither, because chat messages have no link of their own.

## How it finds the moment

1. **Timestamped comments.** A comment like "2:34 the dog walking in" becomes a bubble at 2:34 that reads "the dog walking in". A comment that lists several timestamps gives one bubble per line.
2. **Live chat replay.** On past livestreams and premieres, chat messages carry their exact time in the video. Bloop picks at most one message per 20 seconds and prefers Super Chats and full sentences.
3. **Untimed comments.** Bloop reads the video's transcript and places comments that refer to something specific in it. There are two matchers:
   - **Keywords** scores each 30-second stretch of transcript against the comment (TF-IDF) and keeps only clear winners. It takes milliseconds and works in any Chrome.
   - **On-device AI** adds Chrome's built-in Gemini Nano through the Prompt API. Keyword matches appear first. Nano then checks up to 150 of the most liked comments that keywords missed or placed weakly, and its answers replace theirs as each batch finishes. Comments and transcript stay on your computer.

When several comments compete for the same moment, timestamped comments and comments with more likes take priority. Results for each video are cached for six hours, so a rewatch starts instantly.

### Gemini Nano

On-device matching needs Chrome 138 or later on Windows, macOS 13+, Linux or a Chromebook Plus, 22 GB of free disk, and either a GPU with more than 4 GB of VRAM or 16 GB of RAM and 4 CPU cores. Open the Bloop popup, choose **On-device AI** and press **Download Gemini Nano**. Chrome downloads the model once. Until it's ready, Bloop matches by keywords.

## Data and permissions

Bloop calls `youtube.com/youtubei/v1/*`, the same API the YouTube website uses. Loading comments, transcripts and chat happens without cookies, so Bloop sees what a signed-out visitor sees.

Pressing **Like** on a bubble is the one time Bloop uses your YouTube sign-in. It sends your session cookies, as the YouTube page does, to load that comment's like button and press it. Nothing else acts on your account. YouTube doesn't document this API and can change it, which may stop comments, transcripts or likes working until Bloop is updated.

Settings sync through your Chrome profile. Cached results stay in the extension's local storage. The only permission is `storage`, plus access to `www.youtube.com` for the content script.

## Development

```sh
pnpm dev          # opens Chrome with the extension loaded and hot reload
pnpm test         # unit tests
pnpm typecheck
LIVE=1 pnpm vitest run tests/live.test.ts   # fetches a real video's comments and transcript
```

The live test uses a default video. Set `LIVE_VIDEO` to a video ID to test another one.

- `lib/youtube/` reads YouTube's web API: watch data, comment pages, the transcript panel and chat replay.
- `lib/matching/` holds the keyword and Gemini Nano matchers.
- `lib/cues.ts` turns comments into timed cues and schedules them on screen.
- `components/overlay/` draws the bubbles. `components/ui/` holds the popup controls, built on [UI SDK](https://ui-sdk.dev).
- `entrypoints/youtube.content/` runs on youtube.com. `entrypoints/popup/` is the settings popup.
