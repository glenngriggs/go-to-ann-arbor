// Pickup baseball at Ray Fisher Stadium: walk up to home plate on foot and press get-in ("Play ball"). The player bats
// right-handed from the box beside the plate (controllers.js holds them there in `p.baseball`'s pose) against a pitcher
// who isn't drawn yet: each pitch flies in from the mound, and one press of swing a pitch meets it or not by its timing
// (on time a line drive or over the fence, early pulled, late pushed the other way, too early or late a miss; left and
// right nudge it). A ball in play flies, bounces and rolls, and where it first comes down decides the play by rule
// while there are no fielders: fly balls mostly caught, grounders mostly thrown out, the rest a hit by how far it went.
// Three innings: the visitors' half of each is played out at once and told in a notice, then the player bats till
// three outs; the final score ends the game.
import * as THREE from 'three/webgpu';
import { hot, log, random, rumble } from '../lamp-game.js';
import { groundHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';

// Ray Fisher's diamond, as in data/ball-diamonds.json: home plate (out in front of the grandstand's inside corner, the
// stands behind the backstop), the way to second base, and the outfield fence's distance from home
const FIELD = { x: 523, z: 1307, heading: -0.88, depth: 97 };
const MOUND = 18.44, FENCE = 1.2, INNINGS = 3;
const BALL_R = 0.037;
const AIR_K = 0.5 * 1.2 * Math.PI * BALL_R ** 2 * 0.3 / 0.145; // ½ρA·Cd/m, per metre
const SWING = 0.15; // s from the press to the bat over the plate
const WINDOW = 0.1; // s either side of on time that still meets the ball
const VISITOR_RUNS = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3]; // a half inning's runs, drawn at random
const ORD = ['', '1st', '2nd', '3rd'];
const HITS = ['', 'Single', 'Double', 'Triple', 'Home run'];

// the field's frame: (a, b) is a metres out toward second base and b toward first base's side
const FX = Math.sin(FIELD.heading), FZ = Math.cos(FIELD.heading), RX = -FZ, RZ = FX;
const at = (a, b) => [FIELD.x + FX * a + RX * b, FIELD.z + FZ * a + RZ * b];
const local = (x, z) => { const dx = x - FIELD.x, dz = z - FIELD.z; return [dx * FX + dz * FZ, dx * RX + dz * RZ]; };
// the field is drawn on the lawn's height (ball-diamonds.js)
const turf = (x, z) => groundHeight(x, z) + LIFT.lawn;
const toField = (ang) => (ang < -0.26 ? 'left' : ang > 0.26 ? 'right' : 'center');

// the stance and the swing, by how far through it is (0 set, 0.5 the bat over the plate, 1 followed through): the
// hands, and the way the bat points (turned about the vertical from toward the plate, and lifted), in the batter's own
// space (+X their left, toward the mound; +Z ahead, toward the plate)
const SWING_KEYS = [
  { hands: [-0.12, 1.38, 0.1], turn: -2.5, lift: 1.1 },
  { hands: [0.05, 1.0, 0.42], turn: 0, lift: 0 },
  { hands: [0.2, 1.35, 0.05], turn: 2.4, lift: 0.7 }
];

const _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class BaseballPlay {
  constructor({ scene, cm, cameraSystem, notice, onChange }) {
    this.scene = scene;
    this.cm = cm;
    this.cameraSystem = cameraSystem;
    this.notice = notice;
    this.onChange = onChange;
    this.on = null; // the game being played
    this.build();
  }

  build() {
    const g = this.group = new THREE.Group();
    g.name = 'BaseballPlay';
    g.visible = false;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 16, 12), new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.5, emissive: 0x7a7a7a }));
    this.ball.castShadow = true;
    // the bat: ash, thin at the handle and thick at the barrel, its knob a little below the hands
    this.bat = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.015, 0.84, 12).translate(0, 0.34, 0), new THREE.MeshStandardNodeMaterial({ color: 0xc8a06a, roughness: 0.55 }));
    this.bat.castShadow = true;
    g.add(this.ball, this.bat);
    this.scene.add(g);
    // the inning, outs, count, runners and score, in golf's words line moved up under the top bar (style.css
    // .baseball-line), clear of the key hints and the notices
    const line = this.line = document.createElement('div');
    line.className = 'golf-line baseball-line';
    line.innerHTML = '<div class="golf-words"></div>';
    document.body.appendChild(line);
    this.words = line.firstChild;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    this.line.remove();
    this.on = null;
    if (this.cameraSystem.override === this.camHook) this.cameraSystem.override = null;
    const p = this.cm.entities.person;
    if (p.baseball) p.baseball = null;
  }

  get active() { return !!this.on; }

  // on foot at Ray Fisher's home plate
  homeNear(x, z) { return Math.hypot(x - FIELD.x, z - FIELD.z) < 4; }

  start() {
    const p = this.cm.entities.person;
    this.on = { inning: 1, outs: 0, balls: 0, strikes: 0, bases: [false, false, false], score: { home: 0, away: 0 },
      phase: 'wait', after: 'pitch', t: 0, ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, held: true, phi: 0 };
    // in the right-handed batter's box, their left toward the mound and facing the plate
    const [x, z] = at(0.25, -1.0), y = Math.max(this.cm.getGroundHeight(x, z, 'person'), turf(x, z) - 0.02);
    const h = Math.atan2(-FZ, FX);
    p.position.set(x, y, z);
    p.heading = h;
    p.speed = p.verticalVel = 0;
    this.on.at = { x, y, z, h };
    this.pose(0);
    this.group.visible = true;
    this.ball.visible = false;
    this.line.classList.add('show');
    this.camHook = this.camHook || ((dt, pos, look) => this.camera(dt, pos, look));
    this.cameraSystem.override = this.camHook;
    log('[baseball] play ball at Ray Fisher Stadium');
    this.half();
    this.onChange?.();
  }

  quit(words) {
    if (!this.on) return;
    const p = this.cm.entities.person;
    if (p.baseball) {
      p.baseball = null;
      if (p.rig) p.rig.placed = false;
    }
    this.on = null;
    this.group.visible = false;
    this.line.classList.remove('show');
    if (this.cameraSystem.override === this.camHook) { this.cameraSystem.override = null; this.cameraSystem.followEntity = null; }
    if (words) this.notice(words, 4);
    log('[baseball] stopped playing');
    this.onChange?.();
  }

  // the visitors' half, played out at once (after the third out, in the next inning), then the player bats
  half() {
    const o = this.on;
    if (o.outs >= 3) {
      if (o.inning >= INNINGS) return this.final();
      o.inning++;
    }
    o.outs = o.balls = o.strikes = 0;
    o.bases = [false, false, false];
    const runs = VISITOR_RUNS[Math.floor(random() * VISITOR_RUNS.length)];
    o.score.away += runs;
    // ahead going into the last half: no need to bat it
    if (o.inning === INNINGS && o.score.home > o.score.away) return this.final();
    this.notice(`Top of the ${ORD[o.inning]} · Visitors ${runs ? `score ${runs}` : 'go down in order'} · You're up`, 3);
    o.phase = 'wait'; o.after = 'pitch'; o.t = 3;
    o.inPlay = false;
    this.ball.visible = false;
    this.say();
  }

  final() {
    const { home, away } = this.on.score;
    this.quit(`Final · You ${home}, Visitors ${away} · ${home > away ? 'You win' : home < away ? 'Visitors win' : 'A tie'}`);
  }

  // a pitch from the mound to a random spot over or near the plate, at a random speed
  pitch() {
    const o = this.on, b = o.ball;
    const speed = 30 + random() * 8, side = (random() - 0.5) * 0.7, high = 0.45 + random() * 0.85;
    const [x, z] = at(MOUND - 1.5, 0), [tx, tz] = at(0.2, side);
    const y = turf(x, z) + 1.8, ty = turf(tx, tz) + high, T = Math.hypot(tx - x, tz - z) / speed;
    b.x = x; b.y = y; b.z = z;
    b.vx = (tx - x) / T; b.vz = (tz - z) / T; b.vy = (ty - y) / T + 4.9 * T;
    o.pitch = { T, zone: Math.abs(side) < 0.25 && high > 0.5 && high < 1.1 };
    o.phase = 'pitch'; o.t = 0;
    o.swung = false; o.contact = null; o.swingT = 0; o.phi = 0;
    o.inPlay = o.settled = false;
    this.ball.visible = true;
  }

  // the bat meets the ball at the plate: e is how early (< 0) or late the swing was
  hit(e) {
    const o = this.on, b = o.ball, k = this.cm.keys;
    const q = 1 - Math.abs(e) / WINDOW;
    // early pulls it to left field, late pushes it to right; left and right nudge it
    const nudge = (Number(k.right) || 0) - (Number(k.left) || 0);
    const ang = (e / WINDOW) * 0.95 + nudge * 0.17;
    // met well it's hit hard and on a line, the best of them up and out; met poorly anywhere from the dirt to straight up
    const v = 20 + 24 * q, launch = (q > 0.75 ? 8 + random() * 14 + (q - 0.75) * 60 : -15 + random() * 70) * Math.PI / 180;
    const dx = FX * Math.cos(ang) + RX * Math.sin(ang), dz = FZ * Math.cos(ang) + RZ * Math.sin(ang);
    b.vx = dx * v * Math.cos(launch); b.vz = dz * v * Math.cos(launch); b.vy = v * Math.sin(launch);
    o.phase = 'hit'; o.hang = 0; o.landed = false; o.inPlay = true;
    o.camDir = Math.atan2(b.vz, b.vx);
    rumble(0, 0.3, 0.5 * q, 0.1);
    log(`[baseball] hit ${Math.round(v * 2.237)} mph, ${Math.round(launch * 180 / Math.PI)}° up, ${Math.round(ang * 180 / Math.PI)}° off center (${Math.round(e * 1000)} ms ${e < 0 ? 'early' : 'late'})`);
  }

  // the ball in play: drag and gravity, bouncing and rolling on the ground, over or off the outfield fence
  fly(dt) {
    const o = this.on, b = o.ball;
    o.hang += dt;
    const n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) {
      const v = Math.hypot(b.vx, b.vy, b.vz), kd = AIR_K * v;
      b.vx -= kd * b.vx * h; b.vz -= kd * b.vz * h; b.vy -= (kd * b.vy + 9.8) * h;
      const px = b.x, pz = b.z, r0 = Math.hypot(...local(px, pz));
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      const [a, s] = local(b.x, b.z), r = Math.hypot(a, s), ang = Math.atan2(s, a);
      if (Math.abs(ang) <= Math.PI / 4 && r0 < FIELD.depth && r >= FIELD.depth) {
        if (b.y - turf(b.x, b.z) > FENCE) {
          if (!o.settled) { o.settled = true; this.play(4, `Home run to ${toField(ang)}!`); }
        } else {
          // into the fence: back off it with a little of its speed
          const ux = (b.x - FIELD.x) / r, uz = (b.z - FIELD.z) / r, vr = b.vx * ux + b.vz * uz;
          b.x = px; b.z = pz;
          b.vx -= 1.3 * vr * ux; b.vz -= 1.3 * vr * uz;
          if (!o.settled) this.land(a, s, true);
        }
      }
      const g = turf(b.x, b.z) + BALL_R;
      if (b.y > g) continue;
      b.y = g;
      if (!o.landed) { o.landed = true; if (!o.settled) this.land(a, s, false); }
      if (b.vy < -1.5) { b.vy *= -0.4; b.vx *= 0.75; b.vz *= 0.75; continue; }
      // rolling, slowed by the grass
      b.vy = 0;
      const sp = Math.hypot(b.vx, b.vz), slow = 5 * h;
      if (sp <= slow) b.vx = b.vz = 0;
      else { b.vx *= 1 - slow / sp; b.vz *= 1 - slow / sp; }
    }
    // settled: a second to see where it went, then the camera back behind home for the next pitch (camera)
    if ((o.landed && Math.hypot(b.vx, b.vy, b.vz) < 0.3) || o.hang > 8) { o.phase = 'wait'; o.t = 2.5; }
  }

  // where a ball in play first comes down (or meets the fence) decides it, by rule while there are no fielders: up
  // long enough is caught (well short of the wall), a quick grounder is thrown out, a short line drive now and then
  // caught, the rest a hit by how far
  land(a, s, fence) {
    const o = this.on, r = Math.hypot(a, s), ang = Math.atan2(s, a), to = toField(ang);
    o.settled = true;
    if (Math.abs(ang) > Math.PI / 4) return this.play('foul', 'Foul ball');
    if (!fence && o.hang > 3 && r < FIELD.depth - 12 && random() < 0.85) return this.play('out', r < 40 ? 'Pop out' : `Fly out to ${to}`);
    if (!fence && o.hang < 0.8) return random() < 0.7 ? this.play('out', 'Ground out') : this.play(1, `Single to ${to}`);
    if (!fence && r < 70 && random() < 0.25) return this.play('out', `Lined out to ${to}`);
    const bases = r < 55 ? 1 : r < 90 ? 2 : random() < 0.2 ? 3 : 2;
    this.play(bases, `${HITS[bases]} to ${to}`);
  }

  // a pitch not hit: a strike if swung at or in the zone, else a ball
  called() {
    const o = this.on;
    this.ball.visible = false;
    if (o.swung) this.play('strike', 'Swing and a miss');
    else if (o.pitch.zone) this.play('strike', 'Strike');
    else this.play('ball', 'Ball');
    o.phase = 'wait'; o.t = 1.5;
  }

  // a pitch or a ball in play settled ('ball', 'strike', 'foul', 'out', or a hit's bases): the count, the outs, the
  // runners and the score after it, and what comes next
  play(kind, words) {
    const o = this.on;
    let runs = 0, done = true;
    if (kind === 'ball') {
      if (++o.balls < 4) done = false;
      else { words = 'Ball four'; runs = this.advance(1, true); }
    } else if (kind === 'strike' || kind === 'foul') {
      if (kind === 'strike' || o.strikes < 2) o.strikes++;
      if (o.strikes < 3) done = false;
      else { words = 'Strike three'; o.outs++; }
    } else if (kind === 'out') o.outs++;
    else runs = this.advance(kind, false);
    if (done) o.balls = o.strikes = 0;
    o.score.home += runs;
    if (runs) words += ` · ${runs} ${runs === 1 ? 'run scores' : 'runs score'}`;
    if (o.outs >= 3) words += ' · Three outs';
    // a walk-off in the last inning ends it; three outs bring on the visitors' next half
    o.after = o.inning === INNINGS && o.score.home > o.score.away ? 'end' : o.outs >= 3 ? 'half' : 'pitch';
    this.notice(words, 2.2);
    log(`[baseball] ${words}`);
    this.say();
  }

  // the runners: a walk moves only those forced along, a hit of n bases moves everyone n and the batter to n; the runs
  // that come home
  advance(n, walk) {
    const B = this.on.bases;
    let runs = 0;
    if (walk) {
      if (B[0]) { if (B[1]) { if (B[2]) runs++; B[2] = true; } B[1] = true; }
      B[0] = true;
      return runs;
    }
    for (let i = 2; i >= 0; i--) if (B[i]) { B[i] = false; if (i + n >= 3) runs++; else B[i + n] = true; }
    if (n >= 4) runs++;
    else B[n - 1] = true;
    return runs;
  }

  say() {
    const o = this.on, on = ['1st', '2nd', '3rd'].filter((x, i) => o.bases[i]);
    const text = `${ORD[o.inning]} inning · ${o.outs} ${o.outs === 1 ? 'out' : 'outs'} · ${o.balls}-${o.strikes} · ${on.length ? `On ${on.join(', ')}` : 'Bases empty'} · You ${o.score.home}, Visitors ${o.score.away}`;
    if (this.words.textContent !== text) this.words.textContent = text;
  }

  // the batter's pose and the bat in their hands, phi through the swing (SWING_KEYS)
  pose(phi) {
    const p = this.cm.entities.person;
    const u = phi < 0.5 ? phi * 2 : phi * 2 - 1, s = u * u * (3 - 2 * u), A = SWING_KEYS[phi < 0.5 ? 0 : 1], B = SWING_KEYS[phi < 0.5 ? 1 : 2];
    const hands = A.hands.map((x, i) => x + (B.hands[i] - x) * s);
    const turn = A.turn + (B.turn - A.turn) * s, lift = A.lift + (B.lift - A.lift) * s;
    const dir = [Math.sin(turn) * Math.cos(lift), Math.sin(lift), Math.cos(turn) * Math.cos(lift)];
    const g = p.baseball || (p.baseball = { pose: { hip: [0, 0.95, -0.04], shoulder: [0, 1.45, 0.08], hand: [0, 1.1, 0.3], foot: [0.3, 0.07, 0], standing: true, hands: [[0, 0, 0], [0, 0, 0]] } });
    // both hands on the handle, one above the other
    for (let i = 0; i < 3; i++) { g.pose.hands[0][i] = hands[i]; g.pose.hands[1][i] = hands[i] + dir[i] * 0.09; }
    // the bat, from the hands, into the world
    const h = p.heading, sn = Math.sin(h), cs = Math.cos(h);
    this.bat.position.set(p.position.x + hands[0] * cs + hands[2] * sn, p.position.y + hands[1], p.position.z - hands[0] * sn + hands[2] * cs);
    _v.set(dir[0] * cs + dir[2] * sn, dir[1], -dir[0] * sn + dir[2] * cs).normalize();
    this.bat.quaternion.setFromUnitVectors(_up, _v);
  }

  update(dt) {
    const o = this.on;
    if (!o) return;
    const cm = this.cm, p = cm.entities.person, k = cm.keys;
    // another way of getting about, a teleport or a fall ends the game; a nudge only puts them back in the box
    if (cm.activeMode !== 'person' || p.fallen || p.onBus || p.chute) return this.quit();
    const off = Math.hypot(p.position.x - o.at.x, p.position.z - o.at.z);
    if (off > 6) return this.quit();
    if (off > 0.05) { p.position.set(o.at.x, o.at.y, o.at.z); p.heading = o.at.h; p.speed = p.verticalVel = 0; }
    // swing: one press a pitch, met or missed by its timing
    const pressed = !!k.up && !o.held;
    o.held = !!k.up;
    const b = o.ball;
    if (o.phase === 'pitch') {
      o.t += dt;
      if (pressed && !o.swung) {
        o.swung = true;
        const e = o.t + SWING - o.pitch.T;
        o.contact = Math.abs(e) < WINDOW ? e : null;
      }
      b.vy -= 9.8 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (o.contact !== null && o.t >= o.pitch.T) this.hit(o.contact);
      else if (local(b.x, b.z)[0] < -1) this.called();
    } else if (o.phase === 'hit') this.fly(dt);
    else if ((o.t -= dt) <= 0) {
      if (o.after === 'end') return this.final();
      if (o.after === 'half') this.half();
      else this.pitch();
      if (this.on !== o) return; // (the game over after the visitors' half)
    }
    if (o.swung) o.swingT += dt;
    o.phi = o.swung ? Math.min(1, o.swingT / (2 * SWING)) : 0;
    this.pose(o.phi);
    // the ball, a little bigger far off (and in play, behind it) so it can still be followed
    this.ball.position.set(b.x, b.y, b.z);
    this.ball.scale.setScalar(Math.max(o.inPlay ? 2.5 : 1, Math.min(4, this.cameraSystem.camera.position.distanceTo(this.ball.position) / 12)));
  }

  // the camera: behind and above home plate looking out at the mound while batting, then after the ball once it's hit
  // till a second after it settles (fly), then home again in time for the next pitch
  camera(dt, pos, look) {
    const o = this.on;
    if (!o) return false;
    const b = o.ball;
    if (o.inPlay && !(o.phase === 'wait' && o.t < 1.5)) {
      if (Math.hypot(b.vx, b.vz) > 0.5) o.camDir = Math.atan2(b.vz, b.vx);
      const cx = Math.cos(o.camDir), cz = Math.sin(o.camDir), px = b.x - cx * 12, pz = b.z - cz * 12;
      pos.set(px, Math.max(turf(px, pz) + 3, b.y + 2.5), pz);
      look.set(b.x + cx * 3, b.y, b.z + cz * 3);
      return 2.4;
    }
    const [px, pz] = at(-6, 0), [lx, lz] = at(MOUND, 0);
    pos.set(px, turf(px, pz) + 2.6, pz);
    look.set(lx, turf(lx, lz) + 1, lz);
    return 4;
  }
}

hot(import.meta).accept();
