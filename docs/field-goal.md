# Field goals at the Big House

## The idea

Walk up to Michigan Stadium, press a button and kick field goals. You snap and you kick, and the crowd roars if it's good. It should feel like golf and fishing: walk up, press a button, play.

## The spot

- Kick at the **north end**, toward the posts at about (-29.7, 1474.3).
- The first kick is a 20-yarder from the middle of the field at about (-29.4, 1492.6). Each make moves the ball back 5 yards (4.6 m south), up to 60 yards at midfield. The turf is flat that far.
- You can't walk into the bowl: `controllers.js` lets only cars, the helicopter and anyone already inside past the wall. So the start spot is just outside the north wall, at about (-29, 1400), and starting puts you on the field. Check that spot in the game.

## Starting and stopping

- On foot near that spot, or near the kick spot if you drove in, the get-in hint reads **Kick a field goal**.
- Press it again to stop, and you're back outside the wall. Teleporting stops it too.

## How it plays

One button and three presses:

1. **Snap.** The ball comes back to the hold spot.
2. **Power.** A bar fills and drains like fishing's cast meter. Press to set it. Too little falls short.
3. **Accuracy.** A needle sweeps the bar. Stop it in the green centre band. The further off, the more it hooks or slices. No press means a shank.

The wind pushes the ball at half golf's strength, since the bowl shelters it. It's good if it crosses the crossbar's plane above 3.05 m and between the uprights. Clipping an upright pings and is no good.

The HUD line shows the distance, your streak, your best make and the wind, in golf's words. After each kick you get **It's good!** or **No good · wide left / short / off the upright**. A miss resets the streak. Your best make is saved.

| | Keyboard | Controller |
|---|---|---|
| Snap · power · needle | Space | A |
| Stop kicking | F | X |

On touch, the Jump button kicks, as it swings in golf.

## The field

- The field and maize goalposts are already in `landmarks.js`, but their positions aren't exported. Work them out from `STADIUM.pitch` (`stadium-geodata.js`), `stadiumGround()` (`terrain.js`), `FIELD_Y` (`stadium-shape.js`) and the field sizes in `landmarks.js`.
- Add a football. There's no snapper or holder, so the ball arrives on its own.
- Through `cameraSystem.override`, as golf does, the camera sits behind the spot looking at the posts and then follows the ball.

## Sound

There are no sound files, so each sound is made in code with `sound.samples`, like golf's `strikeSound` and `cupSound`:

- a thump on the kick
- a crowd roar on a make, swelling and fading over about three seconds, louder on longer makes
- one ping off an upright

Each plays only when `soundOn()` is true. A controller rumbles on the kick and on a make.

## Building it

- A new `fieldgoal-play.js`, shaped like `golf-play.js`, with `start`, `update`, `quit`, `dispose` and a `spotNear` like fishing's. The ball flight copies golf's `fly()` steps with plain gravity and drag, not `airAccel`.
- In `main.js`: build it next to golf, fishing and baseball, with `soundOn`. Add the hint, start and stop on the get-in button, the control hints, `update` and `dispose`.
- In `controllers.js`: add `p.fieldGoal` to `updatePerson`'s hold-still line and to the `trainStrike` check. Baseball edits the same lines, so this goes in after it.
- In `style.css`: a needle and a green centre band on `.golf-meter`. Neither exists yet.

## Not for now

- Aiming before the snap.
- A kicking animation, a snapper or a holder.
- Fans in the stands.
- The high school fields in `football-fields.js`, whose posts are wider.

## Done when

You can walk up to the Big House, start, and make a 20-yarder in three presses. The crowd roars and the ball moves back, the streak and best make show, and you can stop at any time. It works with a keyboard, a controller and a touch screen.
