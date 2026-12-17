<div align="center">

<h1>
  <img src="docs/images/bookorbit-icon.png" alt="" width="128" height="128"><br>
  BookOrbit
</h1>

A self-hosted library and reading platform for ebooks, PDFs, audiobooks, and comics.

[![Latest release](https://img.shields.io/github/v/release/bookorbit/bookorbit?label=latest&style=flat-square)](https://github.com/bookorbit/bookorbit/releases)
[![Stars](https://img.shields.io/github/stars/bookorbit/bookorbit?style=flat-square&color=FFC72C)](https://github.com/bookorbit/bookorbit/stargazers)
[![GHCR Pulls](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fbookorbit%2Fbookorbit%2Fbookorbit&query=downloadCount&label=Docker%20Pulls&logo=docker&style=flat-square&color=2496ed)](https://github.com/bookorbit/bookorbit/pkgs/container/bookorbit)

[![Website](https://img.shields.io/badge/Website-bookorbit.app-blue?style=flat-square&logo=googlechrome&logoColor=white&color=4169E1)](https://bookorbit.app)
[![Demo](https://img.shields.io/badge/Demo-live-brightgreen?style=flat-square&logo=rocket&logoColor=white&color=40a829)](https://demo.bookorbit.app/magic?token=2d92cb900e184cf0eb8b11f72cffc6011673d1016e1b300d750eb3d76abc1572)
[![App Store](https://img.shields.io/badge/App_Store-download-0D96F6?style=flat-square&logo=appstore&logoColor=white)](https://apps.apple.com/us/app/bookorbit-the-official-app/id6811807346)
[![Google Play](https://img.shields.io/badge/Google_Play-download-3DDC84?style=flat-square&logo=googleplay&logoColor=white)](https://play.google.com/store/apps/details?id=app.bookorbit.reader)
[![Reddit](https://img.shields.io/badge/Reddit-r%2FBookOrbit-FF4500?style=flat-square&logo=reddit&logoColor=white)](https://www.reddit.com/r/BookOrbit/)

![BookOrbit on the web and on iPhone, both showing Snow Crash in progress. The web dashboard has a reading goal, a reading streak, and book shelves.](docs/images/dashboard-hero.webp)

<p align="center">
  <a href="#what-is-bookorbit">Overview</a> &bull;
  <a href="#quick-start-docker">Quick Start</a> &bull;
  <a href="#bookorbit-mobile-apps">Mobile Apps</a> &bull;
  <a href="#koreader-plugin">KOReader</a> &bull;
  <a href="#features">Features</a> &bull;
  <a href="#documentation-and-contributing">Docs</a> &bull;
  <a href="#community-and-support">Community</a> &bull;
  <a href="#support-bookorbit">Support</a> &bull;
  <a href="#managed-hosting">Hosting</a>
</p>

</div>

---

<a id="what-is-bookorbit"></a>

## 📚 What is BookOrbit?

**[BookOrbit](https://bookorbit.app)** is an open-source, self-hosted ecosystem for everything you read and listen to: ebooks, PDFs, audiobooks, and comics in one library, on iPhone, iPad, Apple Watch, Android, the web, Kobo, and KOReader. Start a chapter on one device and finish it on another; progress, highlights, and status follow you.

Around that core: read-along books that pair an ebook with its audiobook, book requests that find, download, and file new titles, an optional spoiler-free AI reading companion, 12 built-in metadata providers plus 15 ready-made external ones, reading statistics and achievements, OPDS and Send-to-Kindle delivery, multi-user accounts with OIDC/SSO, sync out to Hardcover, Readwise, and StoryGraph, and import from Booklore, Grimmory, Audiobookshelf, and Calibre-Web Automated. All of it runs on infrastructure you control.

![BookOrbit server at the centre. Books come in from library folders, the Library Dock, and book requests. They go out to the web app, iPhone and iPad, Apple Watch, Android, Kobo, and KOReader, to OPDS apps and Send to Kindle, and to Hardcover, Readwise, and StoryGraph.](docs/images/sync-diagram.webp)

<a id="live-demo"></a>

### 🚀 Live Demo

Try the live instance before you install. No account required.

[![Launch Live Demo](https://img.shields.io/badge/Launch%20Live%20Demo-2ea44f?style=for-the-badge&logo=rocket&logoColor=white)](https://demo.bookorbit.app/magic?token=2d92cb900e184cf0eb8b11f72cffc6011673d1016e1b300d750eb3d76abc1572)
[![Visit Website](https://img.shields.io/badge/Visit%20Website-bookorbit.app-4169E1?style=for-the-badge&logo=googlechrome&logoColor=white)](https://bookorbit.app)

> **Note:** The demo includes a sample library of public domain books. Some administrative features are limited in the public demo. Self-hosting BookOrbit provides the full experience.

<a id="quick-start-docker"></a>

## 🐳 Quick Start (Docker)

```bash
mkdir bookorbit && cd bookorbit
mkdir -p books data/app data/postgres
curl -fsSLo .env https://raw.githubusercontent.com/bookorbit/bookorbit/main/.env.example
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/bookorbit/bookorbit/main/docker-compose.yml
```

Edit `.env` and set these required values:

```dotenv
APP_URL=http://your-server-ip:3000   # the URL you'll open in your browser
BOOKS_HOST_PATH=./books              # folder on your server where your book files live

POSTGRES_PASSWORD=         # database password           - openssl rand -hex 24
JWT_SECRET=                # signs login tokens          - openssl rand -hex 32
SETUP_BOOTSTRAP_TOKEN=     # one-time setup wizard token - openssl rand -hex 16
```

If your local book folder is owned by a user other than UID 1000, also set `PUID` and `PGID` to match that owner. Getting these wrong is the most common cause of permission errors on first scan.

Then start:

```bash
docker compose up -d
```

Open `http://your-server-ip:3000` and complete setup using your `SETUP_BOOTSTRAP_TOKEN`.

For the full installation guide including reverse proxy setup, host file permissions, secrets from mounted files, external databases, OIDC hardening, and environment variable reference, see **[bookorbit.app/installation](https://bookorbit.app/installation)**.

<a id="unsupported-storage-configurations"></a>

### Storage requirements

Keep application data, PostgreSQL, and writable paths on local storage. SMB/CIFS and NFS book libraries are supported when the share is mounted read-only and **Read-only library** is enabled in BookOrbit. Use a read-only bind mount in Docker as well. See the [storage guide](docs/STORAGE.md) for setup and scanning.

<a id="bookorbit-mobile-apps"></a>
<a id="bookorbit-for-iphone-and-apple-watch"></a>
<a id="bookorbit-for-android"></a>

## 📱 BookOrbit for iPhone, iPad, Apple Watch & Android

The official apps connect to your own BookOrbit server. Read, listen, download and upload from your phone or tablet, and your place, highlights and listening progress stay in step with the web reader, Kobo and KOReader.

<div align="center">

<a href="https://apps.apple.com/us/app/bookorbit-the-official-app/id6811807346"><img src="https://toolbox.marketingtools.apple.com/api/badges/download-on-the-app-store/black/en-us?size=250x83" alt="Download BookOrbit on the App Store" width="162" height="54"></a>
<a href="https://play.google.com/store/apps/details?id=app.bookorbit.reader"><img src="client/src/assets/google-play-badge.png" alt="Get BookOrbit on Google Play" width="181" height="54"></a>

</div>

### iPhone

![Ten BookOrbit iPhone screens showing Home, the library, ebook reader themes, Read Along, audiobook playback, a comic page, Constellations, achievements, Year in Review, and book requests](docs/images/ios-app-gallery.webp)

### Android

![Eight BookOrbit Android screens showing Home, the library, ebook reader themes, audiobook playback, Constellations, achievements, reading activity, and book requests](docs/images/android-app-gallery.webp)

### Apple Watch

![Four BookOrbit Apple Watch screens showing Home, the library, the listening list, and audiobook playback](docs/images/apple-watch-showcase.webp)

### On iPhone, iPad and Android

<table>
<tr>
<td width="33%"><b>Read</b><br>Ebooks, PDFs and comics, with your fonts and themes</td>
<td width="33%"><b>Listen</b><br>Audiobooks with chapters, 4x speed, CarPlay and Android Auto</td>
<td width="33%"><b>Read Along</b><br>Follow the highlighted text as it is narrated, or read aloud</td>
</tr>
<tr>
<td><b>Go offline</b><br>Downloads for offline use, with progress synced later</td>
<td><b>Reading help</b><br>Recaps, character reminders and Constellations, with server AI on</td>
<td><b>Notebook</b><br>Highlights, notes, bookmarks, reviews and a reading journal</td>
</tr>
<tr>
<td><b>Activity</b><br>Reading stats, achievements and Year in Review</td>
<td><b>Add books</b><br>Request, scan a barcode or shelf, upload, photograph a page</td>
<td><b>Widgets</b><br>Home Screen widgets for what you read and listen to</td>
</tr>
</table>

**Only on Apple devices:** Apple Watch (watchOS 26 or later) with independent offline audiobook playback, and panel-by-panel comics on iPhone.

<details>
<summary><strong>Every app feature in detail</strong></summary>

- **Read**: Ebooks, PDFs and comics, with your choice of fonts, spacing, margins and themes. Look words up, add your own dictionaries and review the words you save.
- **Listen**: Audiobooks with chapters, an Up Next queue, speeds up to 4x and sleep timers, with lock screen controls and car support through CarPlay on iPhone and Android Auto on Android.
- **Read Along and text to speech**: Follow the highlighted text while the narration plays, or have a voice read any ebook aloud.
- **Go offline**: Download books, comics and audiobooks, and progress catches up when the connection returns.
- **Reading help**: Recaps, reminders of who a character is, and answers that use only the pages you have read, plus Constellations, a map of a story's characters, places and terms. These need AI turned on for the server.
- **Notebook**: Highlights, notes, bookmarks, reviews and a reading journal for every book and across the library.
- **Activity**: Reading activity, achievements and Year in Review, the year's reading as a story to share.
- **Add books**: Request missing ones, scan a barcode or a bookshelf, upload files from the device, and photograph a printed page to open the ebook at the same passage. Approvers can approve requests and pick downloads from the phone.
- **Widgets**: Home Screen widgets for what you are reading and listening to.

- **Apple Watch**: Send audiobooks to the watch for independent offline playback, with progress reconciled later.
- **Comics, panel by panel**: The iPhone app can frame each panel in turn.

</details>

<a id="koreader-plugin"></a>

## 🔄 KOReader Plugin

The BookOrbit plugin for KOReader adds progress sync, two-way annotation sync, and a native catalog browser: navigate, search, and download books from your library without leaving the device.

![BookOrbit KOReader Plugin on unbranded e-readers showing Home, book details, catalog browsing, dashboard customization, series, and navigation](docs/images/koreader-plugin-preview.webp)

1. In BookOrbit, go to **Settings > KOReader**, create credentials if prompted, and click **Download Plugin**.
2. Unzip `bookorbit.koplugin.zip`.
3. Copy `bookorbit.koplugin` to `koreader/plugins/` on the device.
4. Restart KOReader and open a book.
5. Use **Tools > BookOrbit Sync** to connect.

The download is pre-configured with your server URL and credentials, so there is no manual entry on the device. For full setup and sync options, see **[bookorbit.app/koreader-plugin](https://bookorbit.app/koreader-plugin)**.

<a id="features"></a>

## ✨ Features

### Reading Experience & Sync

- **Built-in Web Readers**: Ebooks (EPUB, KEPUB, MOBI, AZW3, AZW, FB2), PDFs and DjVu, comics (CBZ, CBR, CB7), and audiobooks (M4B, MP3, M4A, OPUS, OGG, FLAC), with no plugins required.
- **Native Mobile Apps**: Read, listen, download, and upload offline from apps for [iPhone, iPad, Apple Watch, and Android](#bookorbit-mobile-apps).
- **Four-Way Sync (Kobo + KOReader + Web + Mobile Apps)**: Progress and annotations, including deletions, sync both ways between Kobo, KOReader, the web reader, and the mobile apps.
- **Read-Along Books**: Turn an EPUB and its audiobook into one synchronized read-along with each word highlighted as it is spoken, in step across the web reader, the apps, Kobo, and KOReader. Books without audio can be read aloud by a text-to-speech voice.
- **Spoiler-Free Reading Companion**: The mobile apps recap the story so far, remind you who a character is, and answer questions using only the pages you have read. It runs on OpenAI, Anthropic, Gemini, OpenRouter, or a local Ollama, LM Studio, or vLLM, with a monthly spending cap, and stays off until an admin turns it on.
- **KOReader Plugin**: An on-device catalog browser with search, download, and status and rating management, alongside full progress and annotation sync.
- **Annotations & Highlights**: Highlights from the web reader, the mobile apps, KOReader, and Kobo merge into one searchable hub, filterable by color, style, and source and exportable as Markdown, CSV, or JSON.
- **Hardcover, Readwise & StoryGraph Sync**: Push status, progress, reading dates, and ratings to Hardcover on configurable triggers, status and progress to The StoryGraph, and new highlights and notes to Readwise. Hardcover history can be pulled back to fill blank BookOrbit entries.
- **Statistics, Goals & Achievements**: Reading time, heatmaps, streaks, and library health, plus yearly goals, monthly challenges, 80+ achievements, and a history of every finished read and reread. Reading DNA profiles your reading style from your session history.

### Library Management

- **Multiple Libraries**: Per-library folders, scan rules, and format priorities, built to stay fast with tens of thousands of books.
- **12 Built-in Metadata Providers**: Google Books, Open Library, Amazon, Goodreads, Kobo, Hardcover, Audible, Audnexus, Libro.fm, iTunes, ComicVine for comics, and RanobeDB for light novels, plus 15 ready-made [external providers](docs/METADATA_PROVIDERS.md) such as Douban, FantLab, BnF, and MangaBaka. Edits and covers are written back into EPUB, PDF, CBZ, MOBI, AZW, FB2, and audiobook files.
- **Smart Scopes & Collections**: Curated lists and rule-based saved filters, such as "unread science fiction over 400 pages", that update themselves and can sync to Kobo as collections.
- **Book Requests**: Ask for an ebook, an audiobook, or both, and BookOrbit searches your Torznab and Newznab indexers or Prowlarr, downloads through qBittorrent, Transmission, Deluge, rTorrent, NZBGet, SABnzbd, or TorBox, and files the book into the right library. Other users can request too, with an approval step you control.
- **Editions & Duplicate Merging**: The ebook, audiobook, and translation of a book show once in lists, series, and author pages, each keeping its own files and progress. Duplicates merge into one record with progress, highlights, and notes carried over.

### Platform & Delivery

- **Multi-User & SSO**: Per-user permissions and isolated reading data, with native OIDC support for Authentik, Keycloak, and Authelia.
- **Multilingual Interface**: Available in 25 languages, with community translations on [Crowdin](https://crowdin.com/project/bookorbit). See the [localization guide](docs/LOCALIZATION.md).
- **Content Delivery**: OPDS support for compatible apps, Send-to-Kindle via email, and browser drag-and-drop uploads.
- **Automated Ingestion**: Drop files into the Library Dock folder to review them before they reach a library. Each library can have its own dock that adds metadata and, with auto-file on, names and files the books.
- **Migration from Other Apps**: Coming from Booklore, Grimmory, Audiobookshelf, or Calibre-Web Automated? Bring over book details, reading status, progress, and, where the source has them, bookmarks, highlights, and collections.

<details>
<summary><strong>More features</strong></summary>

**Reading**

- **Read in your own fonts**: Upload fonts, including CJK and variable fonts, and tune paragraph spacing and indents while publisher styling stays intact by default.
- **Comics and manga that read naturally**: Series folders laid out the Kavita or Komga way are recognised on their own, and the last page opens the next issue.
- **Audiobooks with the right chapters**: Fix missing or wrong chapters by pulling them from Audible or the ebook, with cuts that snap to the pauses in the audio.

**Your library**

- **See which volumes you are missing**: Every series shows what you have read, what you own and the gaps in between.
- **Find any book in seconds**: Sort on any field with a second level, filter on anything, open a page for every genre and tag, switch to a sortable table, or press Command-K to search from anywhere.
- **Track what matters to you**: Add your own fields, such as a date, a number, a link or a yes/no, then sort and filter by them; their values are saved into EPUB, PDF and CBZ files.
- **More metadata sources**: The ready-made external providers are AudioSilo, BnF, Databáze knih, Douban, FantLab, J-Novel Club, Kakao, Libris, LubimyCzytac, MangaBaka, Moly, Romance.io, Soundbooth Theater, Yandex Books, and YES24. Cover art is sourced from iTunes, DuckDuckGo, and AudiobookCovers.

**On your devices**

- **Your Kobo store books too**: Books bought from the Kobo store and Kobo Plus titles arrive on the device alongside your BookOrbit library.

**Running the server**

- **Works behind your login proxy**: Kobo, KOReader and OPDS keep syncing when Cloudflare Access, Authelia or another login proxy sits in front of BookOrbit.
- **Automate with API keys**: Give scripts and automations their own keys, limited to read-only access, chosen permissions or chosen libraries.
- **Every long task in view**: The Jobs page shows what is running, waiting or failed, with pause, resume, reorder and cancel, and bulk actions keep going after you close the tab.

</details>

<a id="how-i-actually-use-bookorbit"></a>

## 📖 A Typical Workflow

One read-along EPUB3 per book: listened to on iPhone, carried offline to Apple Watch for runs, read on a Kobo through KOReader, and picked up again on the laptop. One file, one reading position, no reconciling an audiobook against an ebook.

Read the full walkthrough at **[bookorbit.app/my-workflow](https://bookorbit.app/my-workflow)**.

<a id="community-and-support"></a>
<a id="help-and-community"></a>

## 💬 Help and Community

[![Crowdin](https://img.shields.io/badge/Crowdin-translate-2E3340?style=flat-square&logo=crowdin&logoColor=white)](https://crowdin.com/project/bookorbit)
[![Contributing](https://img.shields.io/badge/Contributing-guide-orange?style=flat-square&logo=handshake&logoColor=white)](https://github.com/bookorbit/bookorbit/blob/main/CONTRIBUTING.md)
[![Coverage](https://img.shields.io/codecov/c/github/bookorbit/bookorbit?style=flat-square&flag=server&token=F6TADEFCUV&label=server%20coverage)](https://codecov.io/gh/bookorbit/bookorbit)

<a id="documentation-and-contributing"></a>

### Where to go

| Need                         | Where                                                                                                                                                                                                           |
| :--------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Questions and help**       | [Ask in GitHub Issues](https://github.com/bookorbit/bookorbit/issues/new?template=question.yml) or [browse help requests](https://github.com/bookorbit/bookorbit/issues?q=is%3Aissue%20label%3Asupport)         |
| **Community conversations**  | [Start a conversation](https://github.com/bookorbit/bookorbit/issues/new?template=discussion.yml) or [browse community topics](https://github.com/bookorbit/bookorbit/issues?q=is%3Aissue%20label%3Adiscussion) |
| **Bug reports**              | [GitHub Issues](https://github.com/bookorbit/bookorbit/issues/new?template=bug_report.yml)                                                                                                                      |
| **Feature requests**         | [GitHub Issues](https://github.com/bookorbit/bookorbit/issues/new?template=feature_request.yml)                                                                                                                 |
| **Security vulnerabilities** | Follow the private reporting process in the [Security Policy](.github/SECURITY.md)                                                                                                                              |
| **Documentation**            | [User documentation](https://bookorbit.app/what-is-bookorbit) and [feature guides](docs/README.md)                                                                                                              |
| **Contributing**             | [Contributing guide](CONTRIBUTING.md) and [local development](docs/DEVELOPMENT.md)                                                                                                                              |
| **Translations**             | [Crowdin](https://crowdin.com/project/bookorbit), with the workflow [below](#translations)                                                                                                                      |

Questions are welcome, even if you are unsure whether something is a bug. Share workflows, your setup, or companion apps in community conversations. See the [community guide](docs/COMMUNITY.md) for choosing a category and how topics are handled.

<a id="translations"></a>

## 🌐 Translations

Help translate BookOrbit into your language on [Crowdin](https://crowdin.com/project/bookorbit).

When adding user-facing text in code, add the Vue I18n key only to `client/src/locales/en.json`. Do not edit non-English catalogs in a feature pull request; untranslated keys fall back to English until Crowdin provides a translation. See [docs/LOCALIZATION.md](docs/LOCALIZATION.md) for the complete workflow.

[![Translation progress](https://raw.githubusercontent.com/bookorbit/bookorbit/generated-charts/translation-progress.svg)](https://crowdin.com/project/bookorbit)

<a id="repository-activity"></a>
<a id="growth"></a>
<a id="star-history"></a>

## 📈 Project Activity

[![BookOrbit commit activity over the last 12 months](https://raw.githubusercontent.com/bookorbit/bookorbit/generated-charts/commit-activity.svg)](https://github.com/bookorbit/bookorbit/graphs/commit-activity)

[![BookOrbit GitHub stars over time and container image pulls](https://raw.githubusercontent.com/bookorbit/bookorbit/generated-charts/growth.svg)](https://github.com/bookorbit/bookorbit/stargazers)

<a id="support-bookorbit"></a>

## ❤️ Support BookOrbit

BookOrbit is built and maintained independently: the server and web app, the Kobo and KOReader integrations, and the native apps for iPhone, iPad, Apple Watch, and Android. Support makes that pace sustainable and leaves more room for careful development.

<div align="center">

[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/neonbookorbit)
[![Open Collective](https://img.shields.io/badge/Open%20Collective-Contribute-7FADF2?style=for-the-badge&logo=opencollective&logoColor=white)](https://opencollective.com/bookorbit)
[![Star on GitHub](https://img.shields.io/badge/GitHub-Star-FFC72C?style=for-the-badge&logo=github&logoColor=white)](https://github.com/bookorbit/bookorbit)

<a href="https://apps.apple.com/us/app/bookorbit-the-official-app/id6811807346"><img src="https://toolbox.marketingtools.apple.com/api/badges/download-on-the-app-store/black/en-us?size=250x83" alt="Download BookOrbit on the App Store" width="162" height="54"></a>
<a href="https://play.google.com/store/apps/details?id=app.bookorbit.reader"><img src="client/src/assets/google-play-badge.png" alt="Get BookOrbit on Google Play" width="181" height="54"></a>

</div>

Financial support is entirely optional. Using BookOrbit, recommending it to others, starring the repository, [reporting a bug](https://github.com/bookorbit/bookorbit/issues/new?template=bug_report.yml), or [translating it on Crowdin](https://crowdin.com/project/bookorbit) also makes a meaningful difference.

<a id="managed-hosting"></a>

## ☁️ Managed Hosting

Prefer a hosted instance without managing Docker or servers? [Zenith offers BookOrbit hosting](https://zenith.hosting/host/bookorbit) with a web file browser for uploads, access controls, and resource usage insights.

[![Deploy with Zenith](https://cdn.zenith.hosting/buttons/deploy-with-zenith.svg)](https://zenith.hosting/host/bookorbit)

<a id="a-note-on-the-api"></a>
<a id="api-compatibility"></a>

## 🔌 API Compatibility

> [!IMPORTANT]
> BookOrbit's API evolves alongside its official clients. Backwards compatibility is maintained for released official apps, but the API is not currently a stable public integration surface, and compatibility with third-party clients is not guaranteed. For the most reliable experience, use the official apps, OPDS, Kobo sync, or the KOReader plugin.

<a id="credits"></a>

## 🙏 Credits

Thanks to the Storyteller team for the libraries and models behind BookOrbit's read-aloud generation. [Storyteller credits](docs/READ_ALOUD.md#credits)

<a id="license-and-attribution"></a>

## ⚖️ License and Attribution

Copyright (C) 2025-2026 neon and BookOrbit contributors.

BookOrbit is licensed under the **[GNU Affero General Public License v3.0 only](LICENSE)**.

BookOrbit material whose copyright holders have authorized them is also subject to the **[BookOrbit Additional Terms](ADDITIONAL_TERMS.md)** under sections 7(b), 7(c), 7(d), and 7(e) of the GNU AGPL v3. See the **[Attribution and Legal Notice](NOTICE)** for the required attribution.

---

<a id="keepach-fork"></a>

## 🍴 About this fork (KeePach/bookorbit)

This is a personal fork of [bookorbit/bookorbit](https://github.com/bookorbit/bookorbit). Everything above this section is upstream's README. Everything in this section describes what the fork adds.

> [!WARNING]
> **The changes in this fork were vibecoded.** They were written with an AI coding assistant (Claude), directed and tested by the fork's owner on one home server. They were not reviewed by the BookOrbit maintainers and are not part of any official release.
>
> **Everything in this fork is provided "as is", without warranty of any kind, and no support is offered or expected.** Fork features may break, change or disappear at any time, including after an upstream update. Use them at your own risk and keep backups of your database and library. Issues and requests about fork features may go unanswered, and they must not be reported to the upstream BookOrbit project.

The fork does not publish Docker images or releases. To run it, build the image yourself from this repository (see [Setting up the fork](#keepach-fork-setup)). The upstream Quick Start above installs upstream BookOrbit, without any of these changes.

<a id="keepach-fork-features"></a>

### What the fork adds

> [!IMPORTANT]
> **The MangaBaka features need the modified MangaBaka provider** from [KeePach/bookorbit-mangabaka-modification](https://github.com/KeePach/bookorbit-mangabaka-modification) (`providers/mangabaka`), not the official one. The MangaBaka reading sync reads each book's chapter and volume from the ids that provider writes (`{id}v12`, `{id}vol3`, `{id}vol3v12`), so with another provider it has nothing to send. The licensing check matches series by those ids first and falls back to titles. Setup is in the YAML example below and in that provider's README.

**Manga and series**

- **Upcoming volumes.** Track the next volumes of a series from its page (volume, release date, cover, note). Each series has one store link, saved even while no volume is listed, so you know where to look for the next announcement; the Upcoming list and the calendar events link to it. A tracked series is **No date** until someone works on it, then follows its oldest volume not marked **Got it** (out, today, soon, scheduled), then is **Up to date** once every volume is in, and **Check due** after the check interval (30 days by default). Covers of tracked series get a colored frame and badge in that status. An **Upcoming** page in the sidebar shows each series once, in the month of its oldest waiting volume, with the later ones as colored chips; tabs keep the **No date** and **Up to date** series apart, and an **Options** tab holds the settings. A dashboard shelf, a calendar feed (`.ics` link or download) and daily reminders through BookOrbit's notifications ("out today", "out soon", "time to check") follow the same statuses. A volume without a cover can get its own cover reminder (look again every N days, set in its edit dialog); a due one is marked on its card and sends a "look for a cover" notification (not a calendar event), without changing the series' status. Backups from the older userscript can be imported on a series page.
- **MangaBaka licensing check.** Pick your manga libraries in the Upcoming page's **Options** tab. BookOrbit downloads MangaBaka's database dump, marks which series have an official English release (and by which publisher), and starts tracking the licensed ones. When MangaBaka later says a series is not licensed after all, a series the check started tracking stops being tracked, unless you already worked on it (a volume, a check, a store link). A per-series override fixes a wrong match.
- **MangaBaka reading sync.** Pushes the reading state of the series you choose to your own MangaBaka library, the same way BookOrbit syncs to Hardcover, but per series and without percentages:
  - Turn on **Sync to MangaBaka** on a series page. Your MangaBaka personal access token goes in the **MangaBaka reading sync** card in the Upcoming page's **Options** tab.
  - The chapter and volume come from each book's MangaBaka id (`{id}v12` is chapter 12, `{id}vol3` is volume 3, `{id}vol3v12` is both), counting the books marked read.
  - The state follows your books: reading, rereading, paused (on hold), dropped (abandoned), plan to read. It becomes **completed** only when MangaBaka lists the series as completed and you have read its last listed chapter.
  - One way only. A chapter or volume number is never lowered on MangaBaka, and your rating, notes and lists there are never touched.
  - It runs a few seconds after a status change (web, KOReader or Kobo), on "Sync now", and once a day.
- **Convert comics with KCC.** "Convert with KCC" on a comic's page, or for a selection from the library page, runs [Kindle Comic Converter](https://github.com/ciromattia/kcc) in its own container. Saved option presets, a progress card, leaving out chosen pages (scanlator credits, for example), and either **Keep** (writes `Name_kcc.cbz` next to the original) or **Replace** (swaps the file, then renames it with the library's naming pattern). BookOrbit's metadata is written into the result's `ComicInfo.xml`, and a converted copy links to its book in KOReader without manual linking. Sources: CBZ, CBR, CB7 and PDF. Output: CBZ.

**Metadata**

- **External providers get more to work with.** BookOrbit sends the book's series name and index to external providers, and reads an optional `displayTitle` from their results. A provider can then match a file named with a romanized or native title against an English series without the match being dropped.
- **Tags field rule.** Provider tags merge as their own field, separately from genres, with a Tags row in the manual match dialog. Auto-fill and refresh pass tags through too.
- **Companion providers**, in [KeePach/bookorbit-mangabaka-modification](https://github.com/KeePach/bookorbit-mangabaka-modification):
  - **MangaBaka (modified):** reads chapter and volume numbers from file names, ranges, romanized titles, and tags a series that exists both as a comic and as a novel (`Solo Leveling (Manhwa)` and `Solo Leveling (Novel)`).
  - **BookWalker:** volumes, chapters and series from the English store at bookwalker.com.

**Calibre libraries**

- **Calibre custom columns fill BookOrbit custom fields.** A custom field whose key matches a Calibre column's lookup name (`collection` for `#collection`) is filled from each book's `metadata.opf`, kept up to date after scans, and usable in smart scopes. Calibre's value always wins.
- **Calibre subtitle column.** `#subtitle` fills BookOrbit's own Subtitle field (unless the field is locked).

**Kobo and KOReader**

- **Fanfic and web novel updates over Wi-Fi (KOReader plugin).** After a manual Sync now, the plugin checks the libraries you choose for updated files (for example fics FanFicFare updated in Calibre) and swaps them on the device in place. A finished fic with new chapters is reopened as reading, with the percentage rescaled to the longer text, and BookOrbit is told. Copies sent over USB from Calibre are linked to their BookOrbit book automatically, by Calibre uuid or by path.
- **Kepubify options for Kobo sync.** Custom CSS for every converted book, fullscreen reading fixes, a title page with the cover (automatic, always, never) and cover detection, under **Settings > Devices > Kobo**. The bundled kepubify is updated, and stretched SVG images in converted KEPUBs are fitted to the page.

<a id="keepach-fork-setup"></a>

### Setting up the fork

The examples keep upstream's `docker-compose.yml` as it is and put the fork's parts in a `docker-compose.override.yml` next to it. Docker Compose reads both files automatically.

**1. `.env`**: start from upstream's `.env.example` (see the Quick Start above), then change the image line so Compose tags the image it builds:

```dotenv
APP_IMAGE=bookorbit-fork:local
```

**2. `docker-compose.override.yml`**: build the app from the fork, and add the optional companion containers you want. Remove the services you don't need.

```yaml
services:
  app:
    # Build BookOrbit from the fork instead of pulling upstream's image.
    build:
      context: https://github.com/KeePach/bookorbit.git#main
    pull_policy: build
    environment:
      # Convert with KCC (only with the kcc service below).
      FORK_KCC_URL: http://kcc:8090
      # Optional fork settings, shown with their defaults:
      # FORK_KCC_WORK_DIR: /data/fork-kcc
      # FORK_KCC_TIMEOUT_SECONDS: "3600"
      # FORK_CALIBRE_COLUMNS_POLL_SECONDS: "60"        # 0 turns the Calibre column sync off
      # FORK_CALIBRE_COLUMN_LINKS: "kobo_shelf=#category, words=-"
      # FORK_CALIBRE_SUBTITLE_COLUMN: "#subtitle"      # "-" turns it off
      # FORK_MANGABAKA_SYNC_SWEEP_HOURS: "24"          # 0 turns the daily MangaBaka pass off
      # FORK_MANGABAKA_SYNC_DEBOUNCE_MS: "10000"
    # KCC writes into the comic folders (Name_kcc.cbz with Keep, the file itself with Replace),
    # so mount those library folders writable (no :ro).

  # Kindle Comic Converter, called only by BookOrbit over the compose network.
  kcc:
    container_name: bookorbit-kcc
    build:
      context: https://github.com/KeePach/bookorbit.git#main:docker/fork-kcc
      args:
        KCC_TAG: v13.0.4 # change and rebuild to update KCC
    restart: unless-stopped
    init: true
    user: "${PUID:-1000}:${PGID:-1000}"
    expose:
      - "8090"
    volumes:
      # The same folder BookOrbit sees as /data/fork-kcc.
      - ./data/app/fork-kcc:/work
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true

  # Modified MangaBaka metadata provider, needed by the MangaBaka features.
  # In BookOrbit: http://mangabaka:8080
  mangabaka:
    container_name: bookorbit-mangabaka
    build:
      context: https://github.com/KeePach/bookorbit-mangabaka-modification.git#main:providers/mangabaka
      dockerfile: Dockerfile
    image: mangabaka-provider:local
    restart: unless-stopped
    ports:
      - "127.0.0.1:8081:8080"
    environment:
      PUBLIC_URL: http://localhost:8081 # lets BookOrbit link each MangaBaka id

  # BookWalker metadata provider. In BookOrbit: http://bookwalker:8080
  bookwalker:
    container_name: bookorbit-bookwalker
    build:
      context: https://github.com/KeePach/bookorbit-mangabaka-modification.git#main:providers/bookwalker
      dockerfile: Dockerfile
    image: bookwalker-provider:local
    restart: unless-stopped
    ports:
      - "127.0.0.1:8082:8080"
    environment:
      PUBLIC_URL: http://localhost:8082 # lets BookOrbit link each BookWalker id
    volumes:
      - ./data/bookwalker:/data
```

**3. Build and start:**

```bash
docker compose up -d --build
```

Builds from a Git URL are cached. After the fork changes, rebuild without the cache:

```bash
docker compose build --no-cache app kcc mangabaka bookwalker
docker compose up -d
```

If you build from a local clone instead, use `build: { context: /path/to/bookorbit }` for `app` and `build: /path/to/bookorbit/docker/fork-kcc` for `kcc`, check out `main` and keep the working copy clean before building, and refresh the browser with Ctrl+F5 after a rebuild.

**4. Per feature, inside BookOrbit:**

| Feature                   | Where to set it up                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Upcoming volumes          | On a series page, **Start tracking** (then **Add volume** once a date is announced). Everything gathers on **Upcoming** in the sidebar. **Copy calendar link** there gives a feed for your calendar app.                                                                                                                                                           |
| MangaBaka licensing       | **Upcoming** page, **Options** tab, **MangaBaka licensing** card: tick your manga libraries, **Save libraries**, **Check licensing now**.                                                                                                                                                                                                                          |
| MangaBaka reading sync    | Create a personal access token on mangabaka.org (account settings, API and apps, Personal access tokens) and paste it in the **MangaBaka reading sync** card in the Upcoming page's **Options** tab. Then turn on **Sync to MangaBaka** on each series page. The books need MangaBaka ids, so fetch their metadata from the **modified** MangaBaka provider first. |
| KCC                       | **Settings > Devices > KCC** shows whether BookOrbit reaches the container and holds the presets. For **Keep**, add `*_kcc.cbz` to the library's **Skip files matching** list (**Settings > Libraries**). **Replace** is offered only where the library has both **Write to file** and **Rename files** on.                                                        |
| External providers        | **Settings > Metadata > Providers**, external providers: add `http://mangabaka:8080` and `http://bookwalker:8080`, then press **Test**.                                                                                                                                                                                                                            |
| Tags                      | **Settings > Metadata > Field Rules**: set a rule for **Tags**.                                                                                                                                                                                                                                                                                                    |
| Calibre custom columns    | Point a library at a Calibre library folder (one book per folder, with `metadata.opf`). In **Settings > Metadata > Custom Fields**, create a field whose label is the column's lookup name without `#` (`collection` for `#collection`), then rename the label freely. Overrides go in `FORK_CALIBRE_COLUMN_LINKS`.                                                |
| Fanfic updates (KOReader) | Install the plugin with **Download Plugin** in **Settings > Devices > KOReader** (the fork's plugin files are included). On the device: top menu, **Tools > BookOrbit > Fanfic updates > Libraries to keep updated**. Updates are checked after a manual **Sync now**.                                                                                             |
| Kepubify options          | **Settings > Devices > Kobo**. Changing them regenerates the cached KEPUBs.                                                                                                                                                                                                                                                                                        |

To check that a feature runs, the app logs use tags you can filter on, for example:

```bash
docker logs bookorbit-app 2>&1 | grep -E "mangabaka_sync|calibre_columns|ForkSchema"
```

<a id="keepach-fork-notes"></a>
