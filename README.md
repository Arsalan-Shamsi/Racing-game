# Cops & Robbers 🚔

A top-down chase game you can play right in your browser — no installs, no build step.

## How to play

Open `index.html` in any modern browser (just double-click it), then:

1. **Pick a side** on the menu:
   - 👮 **Cop** — catch the robber before the clock runs out.
   - 🦹 **Robber** — evade the cop and survive **5 minutes** to win.
2. **Choose an AI difficulty** (Easy / Normal / Hard).
3. **Move** with `W` `A` `S` `D` or the arrow keys.

The other character is controlled by the computer: the cop chases, the
robber flees and weaves around obstacles.

## Win conditions

| You play as | You win when... | You lose when... |
|-------------|-----------------|------------------|
| Cop         | You catch the robber | The 5-minute timer hits zero |
| Robber      | The 5-minute timer hits zero | The cop catches you |

## Files

- `index.html` — page layout, menu, and result screens.
- `game.js` — game loop, movement, collision, AI, and win/lose logic.

## Ideas for later

- Multiple robbers or cops
- Power-ups (speed boost, smoke screen)
- Bigger scrolling maps
- Two-player local mode
