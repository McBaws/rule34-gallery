# Testing checklist

Manual checks to run after changing the script.

## Opening and closing

- [x] G and Enter open the gallery on a search page, and the ▦ Gallery button works.
- [x] Hover a thumbnail and press G: it opens at that post.
- [x] It goes fullscreen when it opens and leaves fullscreen when it closes.
- [x] Esc closes the gallery. With Settings, Help or Tags open, Esc closes that first. Try it in Firefox too, where Esc leaves fullscreen but keeps the gallery open.
- [x] Holding Esc in Chrome leaves fullscreen and closes the gallery.
- [x] Clicking the empty background closes the gallery.
- [x] After closing, the page scrolls to the post you were last viewing.
- [x] On a post page with `tags=` in the URL (e.g. `index.php?page=post&s=view&id=17006964&tags=dochi_pi+sort%3Ascore`), the gallery loads that search and opens at the current post if it's on the first page, or at the first result if not.
- [x] On a post page without `tags=`, G does nothing and there's no button.

## Navigation

- [x] ←/→ and A/D go to the previous/next post, and holding them repeats.
- [x] Clicking a thumbnail in the strip opens it without scrolling the strip.
- [x] Keyboard navigation keeps the current thumbnail centred.
- [x] Reaching the end loads the next page with no message. At the real end it says "End of results".
- [x] Shift+↑/↓ and Shift+W/S jump to the previous/next video or GIF, loading more pages if needed, and say "No more videos" at the end.
- [x] The mouse wheel moves between posts when the file fits on screen.
- [x] A trackpad swipe moves only one post.
- [x] Blacklisted tags are skipped.

## Fit, zoom and pan

- [x] F and . cycle Whole → Fill → 100%, with no message.
- [x] In 100% mode, large files open centred left-to-right and top-aligned, and small files show at their real size.
- [x] Ctrl+wheel, right-click+wheel, pinch, Ctrl +/− and E/Q zoom at the cursor, never the page itself.
- [x] Right-click+wheel doesn't open the right-click menu afterwards.
- [x] Double-click zooms 2.5× and double-clicking again resets.
- [x] When zoomed, F resets the zoom instead of changing the fit mode, and Ctrl+0 resets too.
- [x] Dragging pans the file.
- [x] ↑/↓ and W/S scroll a tall or zoomed file in steps, and do nothing when the file fits.
- [x] The wheel scrolls a tall file, and scrolling past the end moves on to the next post.

## Video

- [x] The first video is muted. After you unmute, later videos play with sound, including after a browser restart.
- [x] Volume carries over from video to video and starts at 100%.
- [x] With two tabs, changing the volume in one doesn't change a video already playing in the other, but the other tab's next video uses the new volume.
- [x] Shift+←/→ seeks 5 seconds, with no on-screen text.
- [x] Space and ' play/pause, and X and M mute.
- [x] The video's own controls still work and don't start a drag or close the gallery.

## Toolbar

- [x] Opening the gallery shows the whole toolbar for about 1.5 seconds.
- [x] Moving between posts only flashes the counter.
- [x] The toolbar appears only when the mouse goes near the top, and hides shortly after it leaves.
- [x] The text is readable on a white image.
- [x] Slowly narrow the window. The order should be:
  1. Labelled buttons plus file info.
  2. Icon buttons plus file info.
  3. Icon buttons, no file info.
  4. Tags first, then Fit, wrapping to the left of a second row.
- [x] The file info is never cut off with "…".
- [x] Zooming doesn't make the toolbar switch layouts.
- [x] The file type shows the real extension (JPEG, PNG, GIF, MP4, WEBM).
- [x] A ✓ appears after you download a post.

## Tag list

- [x] It's grouped copyright → character → artist → general → meta, with colours and counts.
- [x] Its width fits the longest tag, and very long tags wrap.
- [x] The image slides left when there's room beside the list, and slides back when it closes.
- [x] It stays below the toolbar when the toolbar is two rows tall.
- [x] It updates when you change posts with it open.
- [x] Clicking outside it closes it without closing the gallery.

## Download and copy

- [x] R and / download the original file. The notice in the bottom right shows a percentage, then changes to "Saved".
- [x] Check the filename pattern, including `{tags}` with a tag containing `/`.
- [x] Copy link copies the original file's URL.

## Settings

- [x] Rebind a key, including a Shift combination. Esc cancels and Backspace clears.
- [x] Reset keys works.
- [x] Change a setting in one tab, then another setting in a second tab: neither undoes the other.
- [x] The timing settings (toolbar, counter, notices, opening toolbar) take effect.
- [x] The "show resized sample" option loads the smaller image while downloads stay the original.
- [x] Turning off fullscreen works.

## Upgrading from an older install

- [x] After updating, any keys that were still on the old defaults change to the new ones (←/→ for posts, M for mute), and keys you rebound yourself stay as they were.
