# Animation Studio

A single-page web app that turns a picture or a sentence into a jointed 2D cut-out puppet and animates it.

Open `index.html`. It is the whole app in one file, so it can be served as-is from GitHub Pages.

## What it does

- **Characters:** a built-in cast of painted characters, each painted by Spicy as a parts sheet in one of the eight styles (photorealistic, 3D animated film, claymation, painted storybook, anime, comic book, paper cut-out, flat cartoon), rigged by the app (each limb followed piece by piece from the shoulder or hip, so sheets that cut a limb into extra pieces still assemble), and paired with a background painted in the same style; then seven drawn characters across three joint tiers. Describe a new one, import a whole picture, or import a parts sheet that is separated, recognized and rigged automatically. After a sheet is rigged, extra pieces can be struck out and the character rigged again.
- **Rig view:** edit outlines, move pieces with snapping, move joints, pull pieces together, set layers, rename pieces, choose what each piece hangs from, add a piece from its own picture, and resize picture pieces.
- **Motion:** built-in actions that refit to any skeleton, a plain-language Director, quick changes, and a pose-to-pose animator.
- **Views:** characters that are the same character seen from different sides can be linked (four-view sheets link themselves). Each timeline step can choose which way the character faces or spin it once, and the app swaps in that view; a missing left or right view is mirrored from the other.
- **Timeline:** one track per character, start positions, speech and thought bubbles, and multi-channel sound.
- **Scenes:** built-in backgrounds, imported pictures, four stage formats, full screen.
- **Saving:** character files, one profile file with everything, Save as to branch a profile under a new name, New profile to start clean (both offer to save first), and video recording.
- **Activity log:** what you ask the app to do (buttons pressed, settings changed, files chosen, pieces dragged, what you tell the Director) is logged and saved inside the profile file. It also holds every prompt the app writes for an image model and a note for each picture Spicy sends back; other replies are not logged.
- **Reference material:** pictures Spicy sends back are kept with the prompt that made them. A checkbox by Save profile chooses whether they go into the saved file.

## Where each feature works

| Feature | Inside claude.ai | Hosted elsewhere |
| --- | --- | --- |
| Director, describe a character, Change rig, picture rigging by AI | Yes | No (these need Claude) |
| Paint with Spicy (calls the `MarkTheArtist/Spicy-krea2` Space) | No (claude.ai blocks calls to other sites) | Yes |
| Everything else | Yes | Yes |

A Hugging Face token entered in the app is kept in that browser's storage only. It is never written to saved files, and it is not in this repository.

## Source

`index.html` is built from `src/`:

- `src/page.html`: markup and styles
- `src/engine.js`: rigs, joint tiers, motion rules, retargeting, timeline joining, parts-sheet logic (no DOM)
- `src/app.js`: the interface
- `src/cast.js`: the painted cast, made by `src/castpack.py` from saved characters and their backgrounds
- `src/build.sh`: joins them into `index.html`

```sh
./src/build.sh                          # rebuild index.html
node src/test.js && node src/test2.js   # engine tests
```

Both test files should end with every section passing.
## Seen the tour? Suggest a change

This app gets better with ideas from the people who use it.

- **Suggest a change:** tap the button in the app, or [open a suggestion](https://github.com/markplaga/Dev1/issues/new?template=suggestion.yml). Approved ideas get built, with your name on them.
- **Show what you made:** post it in [Show and tell](https://github.com/markplaga/Dev1/discussions/categories/show-and-tell), or tag Mark's Workshop on Instagram.

### Ideas from the community

<!-- Add one line per shipped suggestion: - Feature name, suggested by @username (#issue) -->
_Yours could be first._
