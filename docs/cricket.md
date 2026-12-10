# Cricket at Fuller Park

## The idea

Walk onto the big lawn at Fuller Park, pick up a bat and face two overs of pickup cricket from a local bowler. It's much smaller than baseball: you only bat, and a game takes a couple of minutes. Walk up, press a button, play.

## The spot

Fuller Park, on Fuller Rd by the Huron River, northeast of downtown. It's the city's biggest field-sports lawn, flat and open, and close to downtown and North Campus. The Detroit Cricket League's real grounds are at Bicentennial Park on the south edge of town, but this is pickup cricket, and any big flat lawn will do.

The park is already in the game data and inside the map. Put the pitch on the open lawn clear of the soccer lines, trees and pool, at about **x 1634, z -954**, with the boundary about 35 m out. The lawn there is a 39 m circle and almost flat.

## Starting and stopping

- On foot near the batting end, the get-in hint reads **Play cricket**. Press it and a bowler walks out to the far end.
- Press the same button again to stop. Walking more than a few metres away from the crease stops the game too.

## How it plays

- One innings of two overs (12 balls), with 3 wickets. Beat a target picked at random, around 15 to 25 runs.
- The bowler bowls from 20 m away. The ball bounces once and may move a little to one side.
- Press Swing to time your shot. Left and right aim it. Good timing sends it far. Bad timing gives an edge or a miss.
- **Runs:** a short hit is 1, a longer one 2. Past the boundary along the ground is **4**, over it on the full is **6**.
- **Out:** miss and hit the stumps and you're bowled. A high, weak hit is usually caught.
- A small box shows runs, wickets, balls left and the target.

| | Keyboard | Controller |
|---|---|---|
| Swing | Space | A |
| Aim | A / D | Left stick |
| Stop playing | F | X |

Touch screens get a Swing button.

## The field

- A tan pitch strip 20 m long with white creases, stumps at each end, and a thin boundary rope in a circle around it.
- The bowler is one of the usual pedestrians. Both of you wear cricket whites while you play, and you're back in your own clothes when you stop. The bat is a flat blade.
- The ball flies and rolls like the baseball. The stumps fall over when you're bowled.

## Building it

- A new `cricket-play.js`, copied from `baseball-play.js`: keep the swing timing, the ball flight and the camera, and drop the bases and innings.
- A new `cricket-ground.js` for the pitch, stumps and rope, drawn like `football-fields.js`.
- In `main.js` and `controllers.js`: the **Play cricket** hint, control hints, and the same hooks baseball uses.
- Call its state `wicket`, not `cricket`, since the cricket insects in `audio-outdoors.js` already use that name.
- Save your best score, like fishing's best catch.

## Not for now

- Bowling, fielding or running between the wickets yourself.
- Two players.
- Other grounds, like the Detroit Cricket League's at Bicentennial Park.
- Longer games and stats.

## Done when

You can walk up to the pitch at Fuller Park, bat through two overs, hit 4s and 6s, get bowled or caught, see whether you beat the target and stop at any point. It works with a keyboard, a controller and a touch screen.
