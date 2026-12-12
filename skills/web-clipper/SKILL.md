---
name: web-clipper
description: Clip a web page into an Obsidian vault the way Obsidian Web Clipper does — the full body under the clip frontmatter (source/title/author/published/created/description/tags rows) with every image, inline SVG and canvas graph saved locally as wikilinked attachments. Use when asked to clip, save, archive or "crawl back" a URL, to localize remote images in an existing clip, or to make a Markdown file's scripted HTML widget show in Obsidian (--widgets). A page that cannot be fetched headlessly is saved from the user's browser and passed back with --html.
---

# Web Clipper

`$ARGUMENTS — <url> [--out <dir|file.md>] [--html <file>] [--keep-html] [--force]`
`$ARGUMENTS — --localize <existing-note.md>`
`$ARGUMENTS — --widgets <file.md> [--dry-run]`
`$ARGUMENTS — --adopt <raw-clip.md> --to <dest.md> | --release <raw-clip.md> | --unadopt <raw-clip.md>`

## What it produces

```
raw/<Page Title>.md                      ← frontmatter + full body, same shape as Obsidian Web Clipper
raw/assets/<slug>/<slug>-01-<name>.png   ← every image (largest srcset candidate), inline SVG, canvas graph
raw/assets/<slug>/assets.json            ← manifest: url → file, sha256, origin
raw/assets/<slug>/page.html              ← only with --keep-html
```

Frontmatter (template `templates/row.json`, the extension default with `tags: row`):

```yaml
---
source: "https://…"
title: "…"
author: "[[Name]]"
published: 2026-04-27
created: 2026-10-23
description: "…"
tags:
  - "row"
---
```

Images become `![[slug-01-name.png|alt]]`. The attachment folder comes from the vault's
`.obsidian/app.json` (`attachmentFolderPath`), so the links resolve wherever the note is later moved.
The filename is the page title with `# ^ [ ] | / : \` removed, like the extension on macOS.

## Run it

Always through Bash, as the `web-clipper` command: the plugin puts it on PATH, and it writes the
note itself (vault hooks may block the Write/Edit tools under `raw/`). Run from inside the vault,
or pass `--vault <root>`.

```bash
web-clipper <url>                      # → <vault>/raw/<Title>.md
web-clipper <url> --out raw/ai         # choose the folder
web-clipper <url> --html page.html     # page saved from a browser
web-clipper --localize "raw/cs/x.md"   # fetch an old clip's remote images
web-clipper <url> --json               # machine-readable summary
```

Exit codes: `0` ok · `1` prerequisites or usage · `2` fetch failed or page blocked (see below) ·
`3` output exists (use `--force`) · `4` conversion failed, or a `--widgets` block failed ·
`5` note written but some assets stayed remote.

After a run, read the summary on stderr and tell the user the note path, how many assets were saved,
and every warning verbatim. Do not post-edit the clip with Write/Edit; rerun with `--force` instead.

## Adopt a clip into the vault

Moving a clip out of `raw/` is two-phase, so one complete copy exists at every step. Callers such as
zkfy's `clip-to-zk` check the adopted note before releasing the raw one.

```bash
web-clipper --adopt "raw/X.md" --to "111.cs/CS-X.md" --dry-run --json   # plan only
web-clipper --adopt "raw/X.md" --to "111.cs/CS-X.md" --json             # copy; raw/ untouched
web-clipper --release "raw/X.md" --json                                  # good: delete the raw copy
web-clipper --unadopt "raw/X.md" --json                                  # bad: delete the adopted copy
```

- `--adopt` copies the note to `--to` (its folder must exist) and the images to `<attachments>/<stem>/`,
  renamed `<stem>-NN-<name>` (`--stem`, default the destination's stem). Only image-embed targets and
  `<img src>` paths outside code fences change; every copy is checked against `assets.json` sha256.
  Exit `3` when the destination, the image folder or an earlier adoption exists; `4` when an image does not
  match; `1` for a missing note or destination folder. Paths are relative to the current folder.
- The adoption is recorded in `<attachments>/.adoptions.json`. `--release` deletes the raw note and its old
  image folder only for a recorded adoption whose note still exists; `--unadopt` deletes the adopted note and
  its images and keeps the raw clip. Both delete only files the adoption listed.
- `--localize` on an adopted note saves new images into its `<stem>/` folder.

## Show a scripted widget: `--widgets`

A **scripted block** is raw HTML in a Markdown file that holds a `<script>`, such as an interactive
demo in a README. Obsidian strips scripts, so the block shows almost nothing there. `--widgets` runs
each block once in an offline browser and puts its **snapshot** in the block's place: the static HTML
the script left, which Obsidian shows as the page does. A snapshot is a picture in HTML; nothing in it
can be clicked.

```bash
web-clipper --widgets "raw/x.md" --dry-run --json   # list the blocks: no browser, nothing written
web-clipper --widgets "raw/x.md" --json             # replace every block with its snapshot
```

- **Block**: a run of top-level HTML elements, blank lines between them at most, with a `<script>`
  among them. Fenced code is skipped. Its `id` is the first element's `id`, else `widget-N`.
- **Snapshot**: one `<div data-clip-widget="<id>" inert …>…</div>` with no blank line inside. Keep it
  byte for byte when you move or copy it: a blank line ends the HTML block in Obsidian. `--localize`
  leaves its inline SVG and `data:` images in place.
- **Repeatable**: the same file gives the same snapshot. The block gets no network, a clock that starts
  at 2026-01-01T00:00:00Z and runs one second, and a seeded `Math.random`.
- **All or nothing**: exit `0` when every block was replaced, or none was found. Exit `4` when a block
  threw, asked for the network or rendered nothing: the file is unchanged, and each failed block's
  `error` says why. Exit `1` for a missing file or missing Playwright.
- **`--json`**: `note`, `via` (`widgets`), `widgets` (`found`, `rendered`, `failed`), `blocks` (`id`,
  `line`, `status`, `chars`, and `error` when failed), `changed`, `dry_run`, `warnings`.
- **Limits**: only the first state is kept; what a click, a tab or a slider would show is not in the
  snapshot. `:hover` rules, animations and rules for another screen size are dropped, and a warning
  counts them. A range input is drawn as plain elements and a canvas becomes an inline PNG. A visible
  checkbox, select or text input takes the vault theme's look. The bytes come from Chromium, so another
  Chromium version may write different ones.

It needs Python Playwright with Chromium only, not Node or the Clipper CLI.

## Limitation, and the one recourse: `--html`

Headless fetching cannot get past a bot challenge ("Just a moment…", HTTP 403/429), a login wall or
paywall (member-only posts, subscriber newsletters, X articles), or an app that renders nothing
without a session. The script detects these (status code, challenge titles, under 200 characters of
visible text) and stops with **exit 2**. There is no scraping service behind it, by design.

Recourse:

1. Get the rendered page from the user's own browser, where they are logged in:
   - ask the user: Chrome/Edge `⌘S` → "Webpage, HTML Only", or DevTools → Elements → `<html>` →
     Copy → Copy outerHTML into a file; or
   - with Claude in Chrome: navigate to the page, run `document.documentElement.outerHTML` with the
     JavaScript tool, and write the result to a file outside `raw/` (the scratchpad is fine).
2. Rerun with the file. The URL is still required: it fills `source:` and resolves relative links.
   ```bash
   web-clipper <url> --html <file>
   ```

A false alarm (an image-only page with little text) can be pushed through with `--ignore-blocked`.
Other limits: content revealed only by interaction is not captured; a WebGL canvas may screenshot
blank; inlined SVG styles do not cover external `<use>` sprites or CSS animation; the image cache
recorded from the browser session is capped at 200 MB (the rest is downloaded).

## Prerequisites (one-time)

| Need | Check | Install |
|---|---|---|
| Node ≥ 21 | `node --version` | `nvm install 22` |
| Obsidian Web Clipper CLI | `ls ~/Developer/forks/tools/obsidian_clipper/dist/cli.cjs` | `git clone https://github.com/obsidianmd/obsidian-clipper ~/Developer/forks/tools/obsidian_clipper && cd $_ && npm install && npm run build:cli` |
| Python Playwright + Chromium | `python3 -c "import playwright"` | `pip install playwright && playwright install chromium` |

The CLI must be upstream `obsidianmd/obsidian-clipper` at or after commit `5315b30` (after tag 1.7.1);
1.6.2 and 1.7.1 return empty clips. Override locations with `--cli`/`--node`/`--template`,
`OBSIDIAN_CLIPPER_CLI`, or `~/.config/web-clipper/config.json`:

```json
{ "cli": "/path/to/obsidian_clipper/dist/cli.cjs", "node": "/path/to/node", "template": "/path/to/my-clipper.json" }
```

## How it works

```
URL ──▶ [1] fetch ──▶ HTML snapshot ──▶ [2] obsidian-clipper CLI ──▶ Markdown ──▶ [3] assets ──▶ raw/<Title>.md
          │                                   (defuddle + template)                  │
          ├ Playwright: headless Chromium, scrolls for lazy images, records image     ├ bytes from the browser
          │   responses, swaps <canvas>/<svg> ≥48px (outside nav/sidebars) for        │   session, data: URIs, or a
          │   sized <img> placeholders (https://clip-assets.invalid/graph-NN.*)       │   download with UA + Referer
          └ --html FILE|-: the page as saved from a browser                           ├ inline <svg> blocks → .svg files
                                                                                     └ links → ![[file|alt]] wikilinks
```

Stage 2 is the extension's own code, so code fences (with language), pipe tables, footnotes,
callouts, math and the og:image hero rule behave exactly as in a manual clip.

## Template

`templates/row.json` is the extension default with `tags: row` and `source` first. For byte-identical
output with the user's own template: Web Clipper → Settings → the template → Export, then pass
`--template <file>` (or set it in the config). Template rules in the CLI:

- every property needs a `type` (`text`, `multitext`, `date`, `datetime`, `number`, `checkbox`);
- `noteNameFormat`, `noteContentFormat`, `properties` are required; daily-note exports lack them;
- avoid prompt variables (`{{"…"}}`), `{{highlights}}`, `{{selection}}`, the `remove_html`,
  `html_to_json` and `truncate` filters — they render empty or are unavailable outside the browser.

## Verification

```bash
web-clipper --version                                                     # web-clipper <version>
web-clipper https://www.aihero.dev/what-are-tokens --out /tmp/clips --json
```
