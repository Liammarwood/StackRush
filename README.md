# StackRush

A skill-based Tetris alternative played in the browser.  
Lines **never** clear — every placement is permanent, so precision matters.

## How to Play

Open `index.html` in any modern browser (no build step needed).

| Key         | Action        |
|-------------|---------------|
| ← →         | Move left / right |
| ↑           | Rotate        |
| ↓           | Soft drop     |
| Space       | Hard drop     |
| P           | Pause / Resume |

## Game Modes

| Mode   | Description |
|--------|-------------|
| Normal | Classic challenge — messy placements speed the game up, perfect ones slow it down |
| Zen    | No speed changes — practice your stacking without punishment |
| Blitz  | 2-minute high-score sprint |

## Scoring

| Event               | Points          |
|---------------------|-----------------|
| Base placement      | 10              |
| Perfect placement   | +20             |
| Edge bonus          | +15             |
| Combo multiplier    | ×(1.0 + 0.5 per consecutive perfect, max ×8) |

**Perfect placement** — every column of the piece is directly supported (flush landing, no air gaps below).  
**Edge bonus** — the piece covers the left or right wall.  
**Combo** resets to ×1.0 on any messy placement.

## Advanced Mechanics

- **Focus Mode** — after 5 consecutive perfect placements the fall speed is cut to ⅓ for 5 seconds, giving you time to aim precisely.
- **Ghost piece** — semi-transparent preview shows where the piece will land.
- **Danger zone** — the top 4 rows are tinted red as a visual warning.

## Project Structure

```
index.html   – page layout and overlay screens
style.css    – dark arcade styling
game.js      – all game logic and canvas rendering
```