# Pickup baseball at Ray Fisher Stadium

## The idea

Walk into Ray Fisher Stadium, Michigan's baseball park on Hoover St, step up to home plate and start a quick pickup game against some locals. No menus. It should feel like golf and fishing do now: walk up, press a button, play.

## Starting and stopping

- On foot near home plate, the get-in hint reads **Play ball**. Press it and two teams of town players jog onto the field.
- Press the same button again to stop. Walking out of the stadium stops the game too.
- A short notice shows the score at the end of each half inning and when the game ends.

## How it plays

- Three innings. You're the home team.
- **Batting:** the pitcher throws, and you press Swing to time your hit. Left and right aim it to pull it or go the other way. Good timing gives a line drive or a home run. Bad timing gives a foul, a weak grounder or a miss. Your runners run the bases on their own.
- **Pitching:** when the other team bats, aim at a spot in the zone, hold Swing to build speed and let go to throw. Pitches over the middle get hit more often.
- **Fielding:** the computer plays the field for both teams, so it stays simple.
- A small box in the corner shows the inning, outs, count and score.

| | Keyboard | Controller |
|---|---|---|
| Swing / pitch | Space | A |
| Aim | A / D | Left stick |
| Stop playing | F | X |

Touch screens get a Swing button.

## The field

- The stadium's building is already in the city data, but its field isn't drawn. Add it to `ball-diamonds.json` as a full-size diamond (90 ft bases), turned to match the real park.
- The players are the game's usual pedestrians, one team in maize and one in blue.
- The ball flies, bounces and rolls like the golf ball does, and the outfield wall stops it. Anything over the wall is a home run.

## Saving

Like a golf round, the game in progress is saved after each play, so closing the app doesn't lose it. Your wins and losses are saved too.

## Building it

- A new `baseball-play.js`, shaped like `golf-play.js`, with `start`, `update`, `quit`, `snapshot` and `restore`.
- In `main.js`: the **Play ball** hint, the control hints, and hooks into update and saving, next to golf's.
- Ray Fisher's diamond added to `ball-diamonds.json`.

## Not for now

- Playing the field yourself.
- A second player on the other team in split screen.
- Games at the town's other diamonds. That should be easy later, since every diamond already has the same layout.
- Nine innings, stats and leagues.

## Done when

You can walk into Ray Fisher, start a game, bat and pitch through three innings, see the final score and stop at any point. It works with a keyboard, a controller and a touch screen.
