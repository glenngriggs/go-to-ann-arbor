// Field goals at Michigan Stadium: on foot just outside its north wall (or at the kick spot, for someone already in
// the bowl) press get-in ("Kick a field goal") and the player is put on the field beside the ball, facing the north
// goalposts (controllers.js holds them there in `p.fieldGoal`'s pose). One button, three presses: the snap (the ball
// comes back to the hold spot on its own), the power (a bar that fills and drains) and the aim (a needle sweeping the
// bar: stop it in the green middle; the further off, the more the kick starts off line and bends, and no press at all
// shanks it). The ball flies under gravity, light drag and half the wind golf plays in (the bowl shelters it), and
// it's good if it crosses the crossbar's plane over the bar between the uprights. Each make moves the ball back five
// yards, from 20 to 60; a miss starts again at 20. The longest make is kept (`fieldGoalBest`). Stopping puts the
// player back outside the wall, or where they were if they started inside it.
import * as THREE from 'three/webgpu';
import { hot, log, random, rumble, sound, save, load } from '../lamp-game.js';
import { STADIUM, FIELD_Y, bowlSurface } from './stadium-shape.js';
import { groundHeight, stadiumGround } from './terrain.js';

const YD = 0.9144;
// The field as landmarks.js lays it: on its middle, turned so its length (local z) runs along the pitch, local -z to
// the north end. Everything here is worked in the field's own (x, z), +x to the kicker's right
const P = STADIUM.pitch, TURN = Math.PI / 2 - P.angle, COS = Math.cos(TURN), SIN = Math.sin(TURN);
const toX = (lx, lz) => P.cx + lx * COS + lz * SIN;
const toZ = (lx, lz) => P.cz - lx * SIN + lz * COS;
const turf = () => stadiumGround() + FIELD_Y + 0.03;
// the north goalposts: the crossbar's plane 0.6 m behind the end line, the bar 3.05 m up, the uprights 2.82 m either
// side of the middle and 6.1 m tall
const BAR_Z = -(91.4 / 2 + 9.1 + 0.6), BAR_Y = 3.05, POST_X = 2.82, POST_R = 0.06, POST_TOP = BAR_Y + 6.1;
// a kick's yards are from the hold spot to the crossbar's plane; the ball waits for the snap 7 yards ahead of it
const FIRST = 20, STEP = 5, LAST = 60, SNAP = 7 * YD, SNAP_T = 0.45;
const holdZ = (yards) => BAR_Z + yards * YD;
// just outside the north wall (its outer face is at about z 1407 here), on the level ground round the stadium
const START = { x: -29, z: 1400 };
// facing the posts (local -z), as controllers.js reads a heading: (sin h, cos h) ahead
const HEADING = Math.atan2(-SIN, -COS);
const BALL_W = 0.085, BALL_L = 0.14; // the football's half width and half length
// The kick: 38° up, 12 m/s with no power to 30.6 m/s with all of it (that clears the bar from about 70 yards), drag
// (½ρC_dA/m per metre) a little under a tumbling ball's, and the needle's miss from the middle (-0.5 to 0.5) turning
// the kick off line (radians) and bending it (m/s²); inside the green band (CSS .golf-meter b) a miss counts half
const LAUNCH = 38 * Math.PI / 180, V0 = 12, V1 = 30.6, DRAG = 0.006, HOOK = 0.3, CURVE = 3, BAND = 0.08;
const FILL = 0.9; // s for the power bar to fill, and to drain
const MISS = { short: 'short', left: 'wide left', right: 'wide right', upright: 'off the upright' };
const ZERO_WIND = { x: 0, z: 0 };

const noise = (s) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s; };
// the kick: a deep thump of the foot through the ball, falling in pitch, under a short slap of leather
function thumpSound() {
  const R = 48000, n = Math.round(R * 0.3), out = new Float32Array(n);
  let s = 0x2468ace, lo = 0, ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R;
    s = noise(s);
    const w = ((s >>> 0) / 4294967296) * 2 - 1;
    ph += 2 * Math.PI * (55 + 110 * Math.exp(-t * 30)) / R;
    lo += (w - lo) * 0.2;
    out[i] = Math.tanh((Math.sin(ph) * Math.exp(-t * 18) + lo * Math.exp(-t * 90) * 1.6) * 1.5) * 0.8;
  }
  return sound.samples(out, R, 'kick');
}
// the ball off an upright: a click and the hollow pole ringing, partials that don't share a root
function pingSound() {
  const R = 48000, n = Math.round(R * 1.4), out = new Float32Array(n);
  const ring = [[910, 2.6, 0.45], [2480, 3.8, 0.3], [4650, 6, 0.18], [7300, 9, 0.08]];
  let s = 0x13579b;
  for (let i = 0; i < n; i++) {
    const t = i / R;
    s = noise(s);
    let v = (((s >>> 0) / 4294967296) * 2 - 1) * Math.exp(-t * 900) * 0.5;
    for (const [hz, k, a] of ring) v += Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * k) * a;
    out[i] = v * 0.7;
  }
  return sound.samples(out, R, 'upright');
}
// the crowd on a make: noise between about 300 Hz and 2 kHz (one low-pass taken from another), swelling over half a
// second, held, and dying away by three, wavering as a crowd does
function roarSound() {
  const R = 48000, n = Math.round(R * 3.2), out = new Float32Array(n);
  let s = 0x7f4a7c15, hi = 0, lo = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R;
    s = noise(s);
    const w = ((s >>> 0) / 4294967296) * 2 - 1;
    hi += (w - hi) * 0.23; lo += (w - lo) * 0.04;
    const r = Math.min(1, t / 0.5), swell = r * r * (3 - 2 * r), fade = Math.max(0, 1 - Math.max(0, t - 1.4) / 1.8);
    const waver = 1 + 0.18 * Math.sin(t * 5.3) * Math.sin(t * 1.7 + 1);
    out[i] = Math.tanh((hi - lo) * swell * fade * fade * waver * 2.5) * 0.7;
  }
  return sound.samples(out, R, 'roar');
}

// what's under the ball at field (x, z): the turf, the field's wall and the stands' rows, or the ground outside
function groundAt(lx, lz) {
  const x = toX(lx, lz), z = toZ(lx, lz), s = bowlSurface(x, z);
  return s === null ? groundHeight(x, z) : s === FIELD_Y ? turf() : stadiumGround() + s;
}

export class FieldGoalPlay {
  constructor({ scene, cm, cameraSystem, notice, soundOn, onChange }) {
    this.scene = scene;
    this.cm = cm;
    this.cameraSystem = cameraSystem;
    this.notice = notice;
    this.soundOn = soundOn;
    this.onChange = onChange;
    this.on = null; // the kicking going on
    // stood square to the ball, arms a little out (pedestrians.js perch: in the player's space, +z ahead)
    this.pose = { hip: [0, 0.95, 0], shoulder: [0, 1.45, 0.03], hand: [0.3, 1.0, 0.04], foot: [0.16, 0.07, 0], standing: true };
    this.sounds = { kick: thumpSound(), ping: pingSound(), roar: roarSound() };
    this.wind = { x: 0, z: 0 };
    this.build();
  }

  build() {
    const g = this.group = new THREE.Group();
    g.name = 'FieldGoalPlay';
    g.visible = false;
    // the football: a brown spheroid, long along its own z, its white laces along the top
    const ball = this.ball = new THREE.Group();
    const leather = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14).scale(BALL_W, BALL_W, BALL_L), new THREE.MeshStandardNodeMaterial({ color: 0x6b3518, roughness: 0.6 }));
    const laces = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 0.08).translate(0, BALL_W, 0), new THREE.MeshStandardNodeMaterial({ color: 0xf2f2ee, roughness: 0.7 }));
    leather.castShadow = true;
    ball.add(leather, laces);
    ball.rotation.order = 'YXZ'; // turned with the field, then end over end
    g.add(ball);
    this.scene.add(g);
    // the kick, the streak and the wind in plain words, golf's meter over them: the power, then the needle
    const line = this.line = document.createElement('div');
    line.className = 'golf-line';
    line.innerHTML = '<div class="golf-words"></div><div class="golf-meter"><i></i><b></b><s></s></div>';
    document.body.appendChild(line);
    this.words = line.firstChild;
    this.fill = line.lastChild.children[0];
    this.needle = line.lastChild.children[2];
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    this.line.remove();
    this.on = null;
    if (this.cameraSystem.override === this.camHook) this.cameraSystem.override = null;
    const p = this.cm.entities.person;
    if (p.fieldGoal) p.fieldGoal = null;
  }

  get active() { return !!this.on; }

  // on foot at the start spot outside the wall, or at the hold spot inside it
  spotNear(x, z) {
    const hz = holdZ(this.on ? this.on.yards : FIRST);
    return Math.hypot(START.x - x, START.z - z) < 4 || Math.hypot(toX(0, hz) - x, toZ(0, hz) - z) < 4;
  }

  start() {
    if (this.on) return;
    const cm = this.cm, p = cm.entities.person;
    // from inside the bowl they go back where they were after; from outside, to the start spot
    const back = bowlSurface(p.position.x, p.position.z) !== null ? { x: p.position.x, z: p.position.z, heading: p.heading } : { ...START, heading: 0 };
    const hz = holdZ(FIRST);
    cm.teleportActiveTo(toX(0, hz), toZ(0, hz), HEADING);
    this.on = { yards: FIRST, streak: 0, back, phase: 'ready', t: 0, power: 0, needle: 0, held: !!cm.keys.up,
      ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tumble: 0 }, curve: 0, result: null, after: 0, stand: null };
    p.fieldGoal = { pose: this.pose };
    this.lineUp();
    this.group.visible = true;
    this.line.classList.add('show');
    this.camHook = this.camHook || ((dt, pos, look) => this.camera(dt, pos, look));
    this.cameraSystem.override = this.camHook;
    this.notice(`Field goal · ${FIRST} yards`, 2.6);
    log('[fieldgoal] lined up at Michigan Stadium');
    this.onChange?.();
  }

  // Stopped: back outside the wall, or where they came from inside it (left where they are when a teleport, a fall
  // or another way of getting about ended it)
  quit(stay) {
    const o = this.on;
    if (!o) return;
    const p = this.cm.entities.person;
    p.fieldGoal = null;
    if (p.rig) p.rig.placed = false;
    this.on = null;
    this.group.visible = false;
    this.line.classList.remove('show', 'swinging', 'aiming');
    if (this.cameraSystem.override === this.camHook) { this.cameraSystem.override = null; this.cameraSystem.followEntity = null; }
    if (!stay && this.cm.activeMode === 'person') this.cm.teleportActiveTo(o.back.x, o.back.z, o.back.heading);
    log(`[fieldgoal] stopped kicking, streak ${o.streak}`);
    this.onChange?.();
  }

  // the ball down at the line of scrimmage, the player beside and behind the hold spot facing the posts
  lineUp() {
    const o = this.on, b = o.ball, p = this.cm.entities.person, hz = holdZ(o.yards);
    o.phase = 'ready'; o.t = 0; o.power = 0; o.needle = 0; o.result = null; o.after = 0; o.curve = 0;
    b.x = 0; b.z = hz - SNAP; b.y = turf() + BALL_W; b.vx = b.vy = b.vz = 0; b.tumble = 0;
    const sx = toX(-1.5, hz + 2.3), sz = toZ(-1.5, hz + 2.3);
    o.stand = { x: sx, y: this.cm.getGroundHeight(sx, sz, 'person'), z: sz };
    p.position.set(sx, o.stand.y, sz);
    p.heading = HEADING;
    p.speed = p.verticalVel = 0;
    this.say();
  }

  // the wind in the bowl in the field's (x, z): half what a golf ball flies in (outdoors.js), the stands shelter it
  windHere() {
    const w = this.cm.golfWind || ZERO_WIND;
    this.wind.x = 0.5 * (w.x * COS - w.z * SIN);
    this.wind.z = 0.5 * (w.x * SIN + w.z * COS);
    return this.wind;
  }

  say() {
    const o = this.on, best = load('fieldGoalBest'), w = this.windHere(), ws = Math.hypot(w.x, w.z);
    // the wind as golf puts it: how strong, and with, against or across the kick
    let breeze = '';
    if (ws > 0.45) {
      const along = -w.z / ws, way = along > 0.7 ? 'helping' : along < -0.7 ? 'into you' : w.x > 0 ? 'left to right' : 'right to left';
      breeze = ` · Wind ${Math.round(ws * 2.237)} mph ${way}`;
    }
    const text = `${o.yards} yards · Streak ${o.streak}${best ? ` · Best ${best} yd` : ''}${breeze}`;
    if (this.words.textContent !== text) this.words.textContent = text;
  }

  update(dt) {
    const o = this.on;
    if (!o) return;
    const cm = this.cm, p = cm.entities.person, b = o.ball;
    // another way of getting about, a fall or a teleport ends it where they are; a nudge only puts them back
    if (cm.activeMode !== 'person' || p.fallen || p.onBus || p.chute) return this.quit(true);
    const off = Math.hypot(p.position.x - o.stand.x, p.position.z - o.stand.z);
    if (off > 6) return this.quit(true);
    if (off > 0.05) { p.position.set(o.stand.x, o.stand.y, o.stand.z); p.heading = HEADING; }
    const down = !!cm.keys.up, pressed = down && !o.held;
    o.held = down;
    o.t += dt;
    if (o.phase === 'ready') {
      if (pressed) { o.phase = 'snap'; o.t = 0; }
    } else if (o.phase === 'snap') {
      // back in a low arc to the hold spot, and stood on its end there
      const u = Math.min(1, o.t / SNAP_T), hz = holdZ(o.yards);
      b.z = hz - SNAP * (1 - u);
      b.y = turf() + BALL_W + (BALL_L - BALL_W) * u + 0.6 * Math.sin(Math.PI * u);
      if (u >= 1) { b.tumble = -Math.PI / 2 + 0.15; o.phase = 'power'; o.t = 0; }
    } else if (o.phase === 'power') {
      const u = (o.t / FILL) % 2;
      o.power = u < 1 ? u : 2 - u;
      if (pressed) { o.phase = 'aim'; o.t = 0; }
    } else if (o.phase === 'aim') {
      // the needle across and back once, quicker the longer the kick; home without a press is a shank
      const u = o.t / (0.9 - (o.yards - FIRST) * 0.0075);
      o.needle = u < 1 ? u : Math.max(0, 2 - u);
      if (pressed) this.kick(o.needle - 0.5);
      else if (u >= 2) this.kick(null);
    } else if (o.phase === 'flight') {
      this.fly(dt);
      if (o.result && (o.after += dt) > 2.6) this.next();
    }
    // the meter: the power filling and draining, then the needle over it with the power held
    this.line.classList.toggle('swinging', o.phase === 'power' || o.phase === 'aim');
    this.line.classList.toggle('aiming', o.phase === 'aim');
    this.fill.style.transform = `scaleX(${o.power})`;
    this.needle.style.left = `${o.needle * 100}%`;
    // under player one's view: the middle of its half in split screen
    const mid = document.body.classList.contains('split') ? '25%' : '';
    if (this.line.style.left !== mid) this.line.style.left = mid;
    this.ball.position.set(toX(b.x, b.z), b.y, toZ(b.x, b.z));
    this.ball.rotation.set(b.tumble, TURN, 0);
  }

  // Off the hold: the power sets the speed, the needle's miss how far off line it starts and how it bends; with no
  // press it's shanked, weak and well off to one side
  kick(e) {
    const o = this.on, b = o.ball;
    let power = o.power;
    if (e === null) { e = (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.3); power *= 0.6; }
    else if (Math.abs(e) < BAND) e *= 0.5;
    const v = V0 + (V1 - V0) * power, a = e * HOOK, h = v * Math.cos(LAUNCH);
    b.vx = Math.sin(a) * h; b.vz = -Math.cos(a) * h; b.vy = v * Math.sin(LAUNCH);
    o.curve = e * CURVE;
    o.phase = 'flight'; o.t = 0;
    if (this.soundOn()) sound.play(this.sounds.kick, { volume: 0.5 + 0.4 * power, pitch: 0.95 + random() * 0.1 });
    rumble(0, 0.3 + 0.4 * power, 0.4 * power, 0.12);
    log(`[fieldgoal] ${o.yards} yd try: ${Math.round(v * 2.237)} mph off the foot, ${(a * 180 / Math.PI).toFixed(1)}° off line`);
  }

  // the ball through the air, tumbling end over end, in small steps; off the turf, the field's wall and the stands
  fly(dt) {
    const o = this.on, b = o.ball, w = this.windHere();
    const n = Math.ceil(dt / (1 / 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      const rx = b.vx - w.x, rz = b.vz - w.z, s = Math.hypot(rx, b.vy, rz);
      b.vx += (o.curve - DRAG * s * rx) * h;
      b.vy -= (9.8 + DRAG * s * b.vy) * h;
      b.vz -= DRAG * s * rz * h;
      const px = b.x, pz = b.z;
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      if (!o.result && pz > BAR_Z && b.z <= BAR_Z) this.atBar();
      const g = groundAt(b.x, b.z) + BALL_W;
      if (b.y >= g) continue;
      if (!o.result) this.judge('short');
      o.curve = 0;
      // into a wall's face: back off it; onto the ground: a dead bounce, then sliding to a stop
      if (g - b.y > 0.4) { b.x = px; b.z = pz; b.vx *= -0.3; b.vz *= -0.3; continue; }
      b.y = g;
      if (b.vy < -1.5) { b.vy *= -0.35; b.vx *= 0.6; b.vz *= 0.6; } else { b.vy = 0; const k = Math.max(0, 1 - 4 * h); b.vx *= k; b.vz *= k; }
    }
    b.tumble -= dt * Math.min(25, Math.hypot(b.vx, b.vy, b.vz));
  }

  // at the crossbar's plane: over the bar between the uprights is good; into an upright it pings back
  atBar() {
    const o = this.on, b = o.ball, y = b.y - turf(), x = Math.abs(b.x);
    if (y < BAR_Y) return this.judge('short');
    if (Math.abs(x - POST_X) < POST_R + BALL_W && y < POST_TOP) {
      b.z = BAR_Z + 0.01;
      b.vz = -b.vz * 0.3;
      b.vx = Math.sign(b.x) * (x > POST_X ? 1.5 : -1.5);
      o.curve = 0;
      if (this.soundOn()) sound.play(this.sounds.ping, { volume: 0.7, pitch: 0.97 + random() * 0.06 });
      return this.judge('upright');
    }
    this.judge(x < POST_X ? 'good' : b.x < 0 ? 'left' : 'right');
  }

  judge(result) {
    const o = this.on;
    o.result = result;
    o.after = 0;
    if (result === 'good') {
      const best = load('fieldGoalBest') || 0;
      o.streak++;
      if (o.yards > best) save('fieldGoalBest', o.yards);
      this.notice(`It's good!${best && o.yards > best ? ' · a new best' : ''}`, 2.4);
      // the roar louder the longer the make
      if (this.soundOn()) sound.play(this.sounds.roar, { volume: 0.35 + 0.55 * (o.yards - FIRST) / (LAST - FIRST) });
      rumble(0, 0.2, 0.35, 0.25);
    } else {
      o.streak = 0;
      this.notice(`No good · ${MISS[result]}`, 2.4);
    }
    log(`[fieldgoal] ${o.yards} yd: ${result}`);
    this.say();
  }

  // the next kick: five yards back after a make (at most 60), back to 20 after a miss
  next() {
    const o = this.on;
    o.yards = o.result === 'good' ? Math.min(LAST, o.yards + STEP) : FIRST;
    this.lineUp();
  }

  // the camera: behind the hold spot looking at the posts, then after the ball as it flies
  camera(dt, pos, look) {
    const o = this.on;
    if (!o) return false;
    const b = o.ball, top = turf();
    if (o.phase === 'flight') {
      pos.set(toX(b.x * 0.5, b.z + 9), Math.max(top + 2, b.y + 2.5), toZ(b.x * 0.5, b.z + 9));
      look.set(toX(b.x, b.z - 2), b.y, toZ(b.x, b.z - 2));
      return 3;
    }
    // a little to the right of the line, so the kicker on its left is beside the view
    const hz = holdZ(o.yards);
    pos.set(toX(0.6, hz + 8), top + 3, toZ(0.6, hz + 8));
    look.set(toX(0, BAR_Z), top + 4, toZ(0, BAR_Z));
    return 4;
  }
}

hot(import.meta).accept();
