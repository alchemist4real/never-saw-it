# NEVER SAW IT

> "The punch that knocks you out is the one you don't see coming."

Every boxing game measures power, speed and health. This one measures **surprise**.
The oldest truism in the sport is the damage formula.

A game by **alchemist4real studio** (exactly this casing; constant `STUDIO` in `src/app/brand.ts`).

## The one-paragraph pitch

Your opponent is building a model of you. Every punch you throw teaches him what
you throw. You can *see* what he believes: a phantom glove, in his corner's colour,
showing the punch he is sure is coming. Throw that punch and he slips it and makes
you pay. Throw something else and it lands in proportion to how wrong he was.
So you do what real fighters do: you sell him the jab. You sell it again. Then you
throw the hook. He never saw it.

And he is doing exactly the same thing to you. Your own reflexes learn *him*, and
they can be lied to. Your body will believe him. Don't.

## Why a boxing fan nods

| In the gym they say | In the game it is |
| --- | --- |
| "The one you don't see is the one that hurts you" | damage = f(-log2 p(punch)) |
| "Sell the jab" | jabs are cheap and safe to be read on, so they are how you build a belief |
| "A feint only works if he respects the punch" | he only bites on a feint his mind already half-expects (emergent, not scripted) |
| "Counter-punching is reading" | a read power punch leaves the thrower wide open |
| "Don't pull straight back with your chin up" | PULL loses to the CROSS, badly |
| "He's hooking off the jab" | minds learn sequences, not only frequencies |
| "Get off the ropes" | on the ropes you cannot PULL |
| "Kill the body and the head will die" | body shots cut the size of the gas tank |
| "Styles make fights" | every opponent *thinks* differently |

## Visual law (do not break it)

**The world is black-and-white. Only belief has colour.**

- The world: ringside press photography, 1940s-50s. Hard overhead key light, black
  void beyond the ropes, smoke, grain, flashbulbs. Pure greyscale.
- Red (`#ff2b1c`) = what the RED corner's mind believes. Blue (`#1f5bff`) = what the
  BLUE corner's mind believes. Nothing else in the 3D scene or the UI is coloured.
  A red/blue pixel always means "somebody thinks this".
- UI: ink and newsprint. Paper `#e9e6df`, ink `#0b0b0c`. No gradients, no glass, no
  rounded cards, no glow buttons, no emoji. Type does the work.
- Display: League Gothic (wood-type fight poster). Text: Old Standard TT (newspaper).

## Orientation

**Landscape only** (owner's decision). A phone held upright gets the whole stage turned by CSS (`src/app/orient.ts`),
so layouts are always landscape. Inside `#root` use container units (`cqw`, `cqh`) and `@container stage (...)`,
never `vw`/`vh`/`@media (orientation|width)`. Pointer coordinates go through `toStage()`. The shareable newspaper image stays portrait (4:5 and 9:16): it lives on feeds.

## Controls

Five punches, and the touch gesture is the direction the glove travels.

| Punch | Key | Touch (right half) | Gamepad |
| --- | --- | --- | --- |
| JAB | J | tap | X |
| CROSS | K | swipe left | Y |
| HOOK (lead) | L | swipe right | B |
| UPPERCUT | I | swipe up | RB |
| BODY | M | swipe down | A |

| Defence | Key | Touch (left half) | Gamepad |
| --- | --- | --- | --- |
| SLIP left / right | A / D | swipe left / right | left stick |
| DUCK | S | swipe down | left stick |
| PULL back | W | swipe up | left stick |
| GUARD | hold Space | hold | LT |

**Feint:** touch GUARD while your punch is still winding up. The punch is pulled. He
saw it start. If he believed it, he has already moved.

## Rules (source of truth: `src/sim`)

- 60 ticks per second, pure deterministic step function. No `Math.random`, no
  transcendental `Math.*` (engines disagree on last bits; rollback would desync).
- **Mind**: interpolated variable-order model over the last two punches (order 0/1/2)
  with recency decay. `p(x)` is evaluated the instant a windup begins.
  - `p >= readAt` (~.50): **READ**. Auto-slip. Thrower is exposed; reader gets a counter window.
  - `p >= halfAt` (~.27): **HALF**. Auto-block, most damage absorbed.
  - below: **BLIND**. It lands. `bits = -log2 p`. Damage climbs steeply with bits (`surprise()` in `tables.ts`): a guess stings, a lie drops him.
- A fighter who is mid-punch, stunned, or already committed to a reflex has no reflex.
  Feints, trades and counters all fall out of this one rule.
- **Manual defence** overrides your reflexes (evade / block / hit / CRUSH):

|        | jab | cross | hook | upper | body |
| ------ | --- | ----- | ---- | ----- | ---- |
| SLIP   | evade | evade | CRUSH | block | hit |
| DUCK   | block | evade | evade | CRUSH | hit |
| PULL   | hit | CRUSH | block | evade | evade |
| GUARD  | block | block | block | hit | hit |

- **Chin** 0-100, partly recovers. **Gas** pays for punches; body shots shrink the tank.
- **Ground**: landing pushes him to the ropes. On the ropes PULL is gone. Slipping circles you out.
- **The Count**: you are down. The referee counts. *Remember what hit you*: re-enter his
  last punches in order, with your own punch controls. Get it right and you rise, and
  your reflexes have learned that combination. A mistake costs a count.
- **The Corner**: between rounds you see what he believes about you, and choose one:
  WATER (gas), CUTMAN (chin), BURN THE TAPE (he forgets you), STUDY (you read faster).
- Three rounds of 60 s. KO, TKO (3 knockdowns in a round) or decision.

## Modes

1. **The Card**: eight opponents, each a different *theory of mind*. You do not
   out-stat them, you work out how they think.
2. **Shadow**: the game learns your habits. Export them as a link. Your friend fights *you*.
3. **Online**: live 1v1 (room code or quick match), rollback netcode, peer to peer.
4. **The Gym**: playable tutorial. The first knockout must happen within ~40 seconds of first load.

## Signature moment

On a knockout: flashbulb. Then the replay runs **from the loser's eyes**. You see the
phantom he was slipping, in his own colour, and the real glove coming out of the black
at the edge of the frame. Then the front page of tomorrow's paper, with the photograph,
the headline and the number: *"He was 91% sure it was a jab."* Shareable image.
