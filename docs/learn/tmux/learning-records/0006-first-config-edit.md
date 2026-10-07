# First config edit: 4/6, built C-Space G

Lesson 6 (alias + `bind -N` + menu line, popup flags): 4/6 first try. Built `C-Space G` = lazygit popup unaided: alias `[112]` and the `bind -N "work: …"` line were exactly right and show in `C-Space K`. Menu line had one bug: it called `work-lazygit` (a name that doesn't exist) instead of the alias `lazygit-pop`, so the menu item errors while the key works. Lesson wording caused confusion twice (notes popup read as the thing to build; "alias [111]" isn't literal text) — fixed in the lesson.

**Implications:** the weak spot is the *name* linking the three pieces: alias defines it, key and menu must call it verbatim. Quiz misses (which two unknown) likely sit in the popup-flag questions. Next lesson (status-bar module) should re-use "one name, referenced in several places" and re-quiz `-E`/`-d`. Lesson instructions must name exact text and line numbers up front.
