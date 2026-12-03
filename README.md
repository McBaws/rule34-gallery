# Rule34 Gallery

A userscript that adds a gallery mode to rule34.xxx search results, inspired by the gallery in [4chan X](https://github.com/ccd0/4chan-x). 

Search for something, press <kbd>G</kbd>, and every result will open in a full-screen viewer.

![Gallery mode](example.jpg)

## Features

- **High-quality images.** Shows the original high-res file by default instead of the low-quality resized one.
- **Images automatically fit to screen**. Toggle fit mode with a shortcut. Zoom and pan with scroll wheel.
- **Easy downloads.** Download the original file with a single key press.
- **Easy video controls.**  Use keyboard shortcuts to seek, play/pause, mute, and skip to the next or previous video.
- **Ambidextrous** keyboard shortcuts.
- **Endless browsing.** Upcoming files load in the background.
- **Respects your blacklist.**

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open [rule34-gallery.user.js](https://raw.githubusercontent.com/McBaws/rule34-gallery/main/rule34-gallery.user.js) and confirm the install.

The userscript manager checks this repository for updates.

## Usage

Open any rule34.xxx search results page. Press <kbd>G</kbd> or click **▦ Gallery** in the bottom-right corner. If the mouse is over a thumbnail, the gallery opens at that post. Press <kbd>Esc</kbd> to close.

It also works on a post page you opened from a search. The gallery loads the first page of that search and starts at the post you were viewing if it's on that page, or at the first result if not.

Move the mouse to the top edge to show the toolbar. It has the tag list, fit mode, copy link, download, thumbnail toggle, settings and help.

### Keys

Yes the keys are #ambidextrous bro

| Action | Left Hand (WASD) | Right Hand (Arrows) |
|---|---|---|
| Open / close gallery | <kbd>G</kbd> | <kbd>Enter</kbd> |
| Next / previous post | <kbd>D</kbd> / <kbd>A</kbd> | <kbd>→</kbd> / <kbd>←</kbd> |
| Scroll down / up a tall or zoomed file | <kbd>S</kbd> / <kbd>W</kbd> | <kbd>↓</kbd> / <kbd>↑</kbd> |
| Next / previous video | <kbd>Shift</kbd>+<kbd>S</kbd> / <kbd>Shift</kbd>+<kbd>W</kbd> | <kbd>Shift</kbd>+<kbd>↓</kbd> / <kbd>Shift</kbd>+<kbd>↑</kbd> |
| Seek forward / back | <kbd>Shift</kbd>+<kbd>D</kbd> / <kbd>Shift</kbd>+<kbd>A</kbd> | <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>Shift</kbd>+<kbd>←</kbd> |
| Play / pause | <kbd>Space</kbd> | <kbd>'</kbd> |
| Mute | <kbd>X</kbd> | <kbd>M</kbd> |
| Toggle fit / reset zoom | <kbd>F</kbd> | <kbd>.</kbd> |
| Zoom in / out | <kbd>E</kbd> / <kbd>Q</kbd> | <kbd>=</kbd> / <kbd>-</kbd> |
| Download original | <kbd>R</kbd> | <kbd>/</kbd> |
| Open post page | <kbd>C</kbd> | <kbd>;</kbd> |
| Show / hide thumbnails | <kbd>T</kbd> | <kbd>]</kbd> |
| Help | <kbd>H</kbd> | <kbd>?</kbd> |
| Close | <kbd>Esc</kbd> | |

The tag list and copy link have no default keys. You can bind them in Settings.

### Mouse

| Input | Action |
|---|---|
| Ctrl + wheel, right-click + wheel, pinch | Zoom at the cursor |
| Drag | Pan a zoomed or oversized file |
| Wheel | Scroll an oversized file, otherwise go to the next or previous post. Keep scrolling past the edge to move on. |
| Double-click | Zoom 2.5× / reset |
| Click the empty background | Close |

## Notes

- To find each original file, the script loads that post's page in the background, a few at a time, and only for posts near the one you're viewing.
- If the site asks for a captcha while you're browsing, the gallery opens the post's page so you can solve it, then goes back to where you were in the gallery view.
- If downloads fail in Tampermonkey, add the file extension to the whitelist under Settings → Downloads, or set the download mode to "Browser API".

## License

[MIT](LICENSE)
