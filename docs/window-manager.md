# Window manager: AeroSpace + Hyper key

AeroSpace tiles windows like i3 and gives you its own workspaces, so macOS Spaces and Mission Control stay out
of the way. Every key is on **Hyper** (⌘⌃⌥⇧ held together), a modifier no app or terminal uses, so it
never collides with tmux and nvim.

Built 2026-10. Config: `aerospace/.config/aerospace/aerospace.toml`, `karabiner/.config/karabiner/karabiner.json`.

> **Lost? Press `Hyper-Space` then `?`.** This page opens in Quick Look.

---

## 1. Where Hyper comes from

| Keyboard | Hyper | How |
|---|---|---|
| MacBook built-in | hold **right ⌘** | Karabiner rule, built-in keyboard only |
| ZSA Moonlander | a thumb key set to **Hyper** in Oryx (Hyper/Esc dual-function works well) | keyboard firmware, no software |

Karabiner also makes **Caps Lock = Control when held, Esc when tapped** (Control for tmux `C-Space` / `C-hjkl`).
The macOS Caps Lock → Control setting stays on as a fallback for when Karabiner isn't running.
Karabiner leaves the Moonlander alone, so the firmware decides what its keys send.

---

## 2. Keys

The **border colour shows the mode**: blue = normal, orange = `wm` mode (like the armed tmux prefix), red = resize.

### Chords (one press)

| Key | Does |
|---|---|
| `Hyper-h/j/k/l` | focus left / down / up / right |
| `Hyper-T` `B` `E` `C` `O` `M` `A` | go to a workspace (see the map below) |
| `Hyper-1` … `5` | spare workspaces |
| `Hyper-Tab` | back to the last workspace |
| `Hyper-F` | fullscreen the window (AeroSpace's own fullscreen, not macOS's) |
| `Hyper-Space` | enter `wm` mode (the prefix) |

### `wm` mode: `Hyper-Space` then…

| Key | Does | Stays in mode? |
|---|---|---|
| `h/j/k/l` | move the window left / down / up / right | yes, repeat it |
| `H/J/K/L` (shift) | join with the neighbour (make a nested split) | yes |
| `t b e c o m a 1-5` | send the window to that workspace and follow it | no |
| `T B E …` (shift) | send the window there, stay where you are | no |
| `/` | tiles; again flips horizontal ↔ vertical | no |
| `,` | accordion (stacked); again flips | no |
| `f` | float ↔ tile | no |
| `=` | make all sizes equal | no |
| `Backspace` | reset the layout (flatten the tree) | no |
| `Tab` | move this workspace to the next monitor | no |
| `r` | resize mode: `h/l` narrower/wider, `j/k` taller/shorter, `=` balance, `Esc` done | yes |
| `R` (shift) | reload the config (it also reloads by itself on save) | no |
| `?` | this page | no |
| `Esc` / `Enter` / `Hyper-Space` | back to normal | |

### Hyper is taken for

`h j k l f t b e c o m a 1-5 Tab Space`. Keep Raycast (or anything else) off these. Free for Raycast:
`d g i n p q r s u v w x y z`, `0 6-9`, arrows, `;` `'` `[` `]` `-` `\`.
Don't use `Hyper-.` or `Hyper-,`: macOS runs sysdiagnose on those.

---

## 3. Workspace map

| Workspace | Apps pinned there | Monitor when docked |
|---|---|---|
| **T** terminal | Ghostty | LG ultrawide |
| **B** browser | Chrome | LG ultrawide |
| **E** editors | WebStorm, IntelliJ, PyCharm, Zed, Cursor, VS Code, Xcode | LG ultrawide |
| **C** chat | Slack, Spark, Zoom (floating) | **laptop screen** |
| **O** notes | Obsidian, Muse, Logseq | LG ultrawide |
| **M** music | Spotify | LG ultrawide |
| **A** AI apps | Claude, supacode, Conductor, OpenCode | LG ultrawide |
| **1-5** | nothing pinned | wherever you are |

On the laptop alone everything is on the built-in screen. **Always floating:** Zoom, 1Password, Raycast,
CleanShot, Shottr, KeyCastr, Wispr Flow, superwhisper, System Settings, Archive Utility, Finder. AeroSpace also
floats anything it detects as a dialog.

### Changing the map

All in `on-window-detected` at the bottom of `aerospace.toml`. Saving the file reloads it.

- **Editors next to the terminal instead of on E:** in the `# E: editors` block, change
  `move-node-to-workspace E` to `move-node-to-workspace T` on each line. Then you can drop `Hyper-E` and `E`
  from `persistent-workspaces` if you like (or keep E as another spare).
- **Pin a new app:** find its id with `aerospace list-apps` (while it runs) and add a line
  `{ if = 'test %{app-bundle-id} = <id>', run = 'move-node-to-workspace <W>' },`.
- **Float a new app:** same, with `run = 'layout floating'`, above the workspace lines.
- **New workspace letter:** add it to `persistent-workspaces`, add `Hyper-<letter>` in `[mode.main.binding]`,
  `<letter>` and `shift-<letter>` in `[mode.wm.binding]`, and (optional) a monitor in
  `[workspace-to-monitor-force-assignment]`. Check it isn't one of the `wm` mode keys (`h j k l f r`).
- Rules only apply to windows opened afterwards. To tidy existing windows, restart the app or send them with
  `Hyper-Space <letter>`.

---

## 4. One-time macOS setup (each Mac)

1. Install: `brew bundle --file ~/dotfiles/Brewfile` (AeroSpace, Karabiner-Elements, JankyBorders).
2. Link: `cd ~/dotfiles && stow aerospace karabiner`.
3. **Karabiner:** open Karabiner-Elements, allow the driver extension (System Settings → General → Login Items
   & Extensions) and Input Monitoring for `karabiner_grabber`. Turn off "Modify events" for the Moonlander in
   Karabiner → Devices if it shows up. Check in Karabiner-EventViewer that holding right ⌘ + `h` shows all
   four modifiers.
4. **AeroSpace:** open it once and grant Accessibility. `start-at-login` is on, so it starts by itself after that.
5. **System Settings → Desktop & Dock:**
   - Mission Control → **Group windows by application: on** (otherwise hidden windows show up tiny).
   - **Displays have separate Spaces: off** (AeroSpace's recommendation; also stops native fullscreen blanking
     the other screen). Log out and in after changing it.
   - Turn off "Automatically rearrange Spaces based on most recent use".
6. **Display arrangement** (work, LG + laptop): AeroSpace hides windows in a bottom corner of each screen, so
   every screen needs a bottom-left or bottom-right corner that doesn't touch another screen. Laptop **below**
   the LG and centred works; laptop to the side with bottoms lined up also works.
7. **Raycast:** move any hotkeys that use Hyper with the keys listed in section 2.
8. **Moonlander:** in Oryx, put Hyper (or Hyper/Esc) on a thumb key and flash it.
9. Avoid green-button native fullscreen; use `Hyper-F` instead.

---

## 5. If something misbehaves

- **A window tiles but should float:** `Hyper-Space f` now, then add a float rule (section 3).
- **A window vanished:** it's on another workspace. `aerospace list-windows --all` shows where it is.
- **Keys do nothing:** check the border colour. If it's orange or red you're still in a mode (`Esc`). Otherwise
  check Karabiner-EventViewer, and that no other app (Raycast, Moom, Alfred) grabbed that Hyper chord.
- **Tree got messy:** `Hyper-Space Backspace` flattens it.
- **Config error:** `aerospace reload-config` in a terminal prints it.

## 6. Why AeroSpace (decided 2026-10)

Need: i3-style manual tiling, fast workspaces, no native Spaces, no SIP changes (work Mac is under MDM), the same
keys on the MBP keyboard and the Moonlander. AeroSpace is the only mature option that does all of it. Risks:
still beta (0.21.x), the maintainer has been quiet since July 2026, and it isn't notarized. **Fallback: Rift**
(github.com/acsandmann/rift: i3 + scrolling layouts, very active, but relies on native Spaces). Ruled out:
yabai (needs SIP off for Spaces), Amethyst (auto-tiling, Ghostty bugs), komorebi for Mac (paid for work use).

The first try (2025) failed on key clashes (`ctrl-alt-hjkl` took tmux's `C-M-hjkl` resize), apps tiling when
they should float, and not making it a habit. Hyper keys, float rules and start-at-login address those.
