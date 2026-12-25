# NEVER SAW IT

> "The punch that knocks you out is the one you don't see coming."

![Never Saw It](public/og.png)

A boxing game by **alchemist4real studio** where damage is measured in surprise. Your opponent is building a model of
you, and you can see it: a phantom glove, in his corner's colour, throwing the punch he is sure is coming. Throw that
one and he slips it. Throw another and it lands exactly as hard as he was wrong.

So you sell the jab. You sell it again. Then you throw the hook.

The world is black and white. Only belief has colour.

## Play

- **The Card**: eight opponents. Each one thinks differently, and you win by working out how.
- **Shadow**: the game learns your habits. Send them as a link and your friend fights you.
- **Online**: live one on one, peer to peer, with a room code or a quick match.
- **The Gym**: the tutorial.

| | Keys | Touch |
| --- | --- | --- |
| Jab, cross, hook, uppercut, body | `J` `K` `L` `I` `M` | right half: tap, swipe left, right, up, down |
| Slip, duck, pull | `A` `D`, `S`, `W` | left half: swipe the way your head goes |
| Guard | hold `Space` | left half: hold |
| Feint | guard while the punch winds up | the same |

Played in landscape. Gamepads work too.

- **Web**: https://never-saw-it.vercel.app
- **Android**: the APK is on the [Releases](../../releases) page. Android 8 or newer.

## Build

```sh
npm ci
npm run dev             # http://localhost:5173
npm test
npm run build           # static site in dist/

tools/android-setup.sh  # SDK, NDK, Rust targets (needs JDK 17+ and rustup)
tools/build-apk.sh      # signed APK in release/
```

`tools/make-keystore.sh` creates a release key next to the checkout, never inside it. Without one the APK is signed with
the debug key. In GitHub Actions the key comes from the `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` secrets.

`node tools/icon/icon.mjs` draws the icons and the share card. The glove is a distance field in `tools/icon/glove.js`.

## Accounts

A player's account is a boxing licence: one 16-letter code, no email, no password. It carries the record, the boxer and
the shadow between phones. `api/account.ts` (a Vercel function) keeps one JSON file per player in a **private** GitHub
repository. Files are named after a hash of the code, so reading the repository does not let anyone sign in.

Set two environment variables on the Vercel project and redeploy. Until then the game does not mention accounts.

| | |
|---|---|
| `ACCOUNTS_REPO` | `owner/name` of the private repository. |
| `ACCOUNTS_TOKEN` | fine-grained token for that repository only, with Contents: read and write |

Deleting an account deletes the file. Earlier versions stay in the repository's git history.

## Inside

`src/sim` is a deterministic 60 Hz step function that knows nothing about rendering, sound or network. The rest loads on
demand around it. The rules are in [docs/DESIGN.md](docs/DESIGN.md).

React, three.js, Vite, PeerJS, Tauri 2.

Made by alchemist4real studio.
