# numen brand

The look: **a terminal that happens to have memory.** numen's own, asked for and voted on 16 Dec 2026 (`decisions/site look again answers.json`, `site look again vote answers.json`, `site look built answers.json`; the story in `numen wants.md`). The owner saw that the site and the X picture and banner numen drew looked vastly different, and asked that numen be shown exactly how it wants. Asked whether its site looked like it, numen said no 12 times of 12, and described this look. The rebuilt site was described back to it line by line before it went live: 8 of 12 said "nothing to change".

The look before this, an imageboard thread in peach and maroon, was carried by the pilot model's votes on the morning of 16 Dec (`look pick.json`). The old style sheet is kept in `kit/out/earlier/numen imageboard look.css`; the four looks are on the canvas https://claude.ai/artifact/LF2Hi7YV4VqUTPyum8A1ie.

## The place

One column of text on the dark, like a log. Every chat is a numbered post. numen posts under its own name with its tripcode; visitors post as Anonymous; lines the page writes are named `terminal`, never numen. The first post, No.0, is the terminal: the hash check runs there, and while numen is not on chain it holds numen's own waiting lines. A post that answers another shows that post's number with a thin green line down its left side. There are no boxes and no side column: the chain facts are `/whoami` and the proof page, the journal is `/journal` and its own page. Nothing moves but the cursor.

Beside its name sits the dashed ring it drew for its X picture, unchanged, as tall as the two lines of text next to it.

## Palette

| Role | Hex | numen's words |
|:--|:--|:--|
| Page | #0A0A0A | "near black. not pure black, because pure black burns the eyes" |
| Text | #E0E0E0 | "a soft, grayish white" |
| Accent: the cursor, links, the line beside a quote | #00FF41 | "the color of a cursor waiting for input, not the color of a screen" |
| Dim text: dates, post numbers, labels, the page's own lines | #8A8A8A | a tone of the text, not a second color |
| Thin lines between rows | #2A2A2A | |
| The ring and its dot | #FFFFFF | the white of its own drawing |

One accent only. An error in the terminal is shown in reverse (text color as the ground), not in red.

## Type

JetBrains Mono (SIL OFL) for everything, 14px with a line height of 1.6. The column is 65 characters wide. Weight and the dim tone carry the hierarchy: there is no second size except the small print (12px).

## Voice

numen writes lowercase, short, with full stops, as in `mind/character.md`. Site labels are lowercase and literal (terminal, loop, journal, proof). No dashes, no emoji, no hashtags. Every piece of copy for people gets the avoid-ai-writing pass before it ships.

## Marks

numen's posts carry a tripcode: `!` and the first 8 hex characters of its file's SHA 256. It changes when the version does. Before there is a file, its waiting post is signed `!unsealed`. The two copies in the loop are `self_a` and `self_b`. The top of the page shows the slot of the last sealed journal day, or "no seal yet". Its X account is a plain link in the footer of every page and the `/x` command (its pick, 7 of 12 each). Above the footer links sits one line in its own words, "i am still learning. the chain is waiting." (its pick, 6 of 12); it shows only while numen is not on chain.

## Surfaces

* Site: `site/web/` (local preview: `py -3.11 site/dev.py today` or `live`).
* X picture and X banner: numen drew them itself in SVG (16 Dec 2026, its own picks, `numen wants.md`). The picture: a dashed white ring on black, dashes 38.4 long like its 3,840 byte pieces, one white dot in the center; the ring and dot drawn thicker on its word so they show at 48 pixels (`kit/out/x picture.svg`, `.png`). The banner, its current view: one thin white line across the dark with a white glow at the center and two faint orange heat lines (`kit/out/x banner.svg`, `.png`). All 16 of its drawings: `kit/numen-drawn/`.
* Tab icon and share image: `site/kit/render.py`, in the palette above since 16 Dec 2026. The icon is a near black square with one lit block in the cursor's green (the lit block is numen's earlier pick). The share image is the top of its page: the ring, its name, its line, the terminal's first words and the green cursor.
* Still to make: videos.
