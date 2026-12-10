// Pickup cricket at Fuller Park: walk up to the batting crease on foot and press get-in ("Play cricket"). The player
// bats right-handed at the crease (controllers.js holds them there in `p.wicket`'s pose, and has them in whites while
// it's set: `cricket` is the insects' name in audio-outdoors.js) against a bowler in whites, one of the town's people,
// who runs in from the far end and bowls. The ball pitches once on the strip and may move a little off the seam; one
// press of swing a ball meets it or not by its timing (on time hard and far, now and then in the air; early to the leg
// side, late to the off; well off it an edge behind; too early or late a miss; left and right aim it). A ball in play
// flies, bounces and rolls as the baseball does (baseball-play.js), and with no fielders a rule decides it: over the
// rope on the full six, to it along the ground four, a high or edged one mostly caught, the rest 1 or 2 by how far it
// went. A miss that hits the stumps is bowled. Two overs and 3 wickets to make a random target; the best score is kept.
import * as THREE from 'three/webgpu';
import { hot, log, random, rumble, sound, save, load } from '../lamp-game.js';
import { groundHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { PersonCrowd, PersonRig, PERSON_STYLE } from './pedestrians.js';
import { PITCH, CricketGround } from './cricket-ground.js';

const BALLS = 12, WICKETS = 3;
const BALL_R = 0.036;
const AIR_K = 0.5 * 1.2 * Math.PI * BALL_R ** 2 * 0.4 / 0.16; // ½ρA·Cd/m, per metre
const SWING = 0.15; // s from the press to the bat at the ball
const WINDOW = 0.1; // s either side of on time that still meets the ball
const POPPING = 1.22; // the popping crease, in front of the stumps
const BAT = { a: 1.1, b: -0.42 }; // where the batter stands (the pitch's frame, below), on the leg side of the stumps
const HIT = 1.5; // how far in front of the stumps the bat meets the ball
const STUMPS = { half: 0.1143 + BALL_R, top: 0.72 + BALL_R }; // what a ball passing the stumps hits
const BOWL = { a: PITCH.length - 0.9, b: 0.4 }; // where the bowler delivers from, right arm over the wicket
const MARK = BOWL.a + 9; // the start of the run-up
const RUN = 5.5, BACK = 3; // m/s running in and jogging back
const DELIVER = 0.36; // s for the bowling arm to come over; the ball leaves the hand halfway
const BOUNCE = { keep: 0.9, up: 0.5 }; // what of the ball's speed along and up the strip it keeps off the pitch
const DEG = Math.PI / 180;
// where the ball went, by its angle from straight back past the bowler (the off side +): the fielding positions
const PLACES = [[0.35, 'mid-off', 'mid-on'], [1.0, 'cover', 'midwicket'], [1.9, 'point', 'square leg'], [Infinity, 'third man', 'fine leg']];
const place = (ang) => { const p = PLACES.find(([to]) => Math.abs(ang) < to); return ang > 0 ? p[1] : p[2]; };

// the pitch's frame: (a, b) is a metres from the batting end's stumps toward the bowling end and b across it, toward
// the off side (the way the batter faces)
const FX = Math.sin(PITCH.heading), FZ = Math.cos(PITCH.heading), RX = -FZ, RZ = FX;
const END = { x: PITCH.x - FX * PITCH.length / 2, z: PITCH.z - FZ * PITCH.length / 2 };
const at = (a, b) => [END.x + FX * a + RX * b, END.z + FZ * a + RZ * b];
const local = (x, z) => { const dx = x - END.x, dz = z - END.z; return [dx * FX + dz * FZ, dx * RX + dz * RZ]; };
// the pitch is drawn on the lawn's height (cricket-ground.js), and the bowler walks on it
const turf = (x, z) => groundHeight(x, z) + LIFT.lawn;
const lawn = (owner, x, z) => turf(x, z);
const IN = Math.atan2(-FX, -FZ), OUT = PITCH.heading; // the bowler facing the batter, and walking back

// the stance and the shot, by how far through it is (0 the bat grounded, 0.3 the backlift, 0.5 the bat at the ball, 1
// followed through): the hands, and the way the bat points (turned about the vertical from ahead, and lifted), in the
// batter's own space (+X their left, toward the bowler; +Z ahead, to the off side)
const SHOT = [
  { at: 0, hands: [0, 0.84, 0.22], turn: -0.3, lift: -1.35 },
  { at: 0.3, hands: [-0.12, 1.25, 0.12], turn: -2.4, lift: 0.9 },
  { at: 0.5, hands: [0.2, 0.85, 0.3], turn: 0.9, lift: -1.1 },
  { at: 1, hands: [0.35, 1.45, 0.15], turn: 1.6, lift: 1.1 }
];
// the bowler's arms coming over, by how far through (0 gathered, 0.5 the ball let go, 1 followed through): the left
// and right hands and the lean forward, in the bowler's own space (as the batter's)
const DELIVERY = [
  { hands: [[0.2, 1.95, 0.3], [-0.25, 1.05, -0.35]], lean: 0 },
  { hands: [[0.3, 1.15, -0.1], [-0.12, 2.05, 0.12]], lean: 0.1 },
  { hands: [[0.3, 1.0, -0.3], [0.25, 0.95, 0.4]], lean: 0.3 }
];

// the bat on the ball: a short wooden knock (higher, the ball into the stumps)
function knockSound() {
  const R = 48000, n = Math.round(R * 0.22), out = new Float32Array(n);
  const ring = [[540, 38, 0.45], [1180, 55, 0.3], [2350, 90, 0.15]];
  let s = 0x2468ace, lo = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    lo += (((s >>> 0) / 4294967296) * 2 - 1 - lo) * 0.3;
    let v = lo * Math.exp(-t * 180) * 1.1;
    for (const [hz, k, a] of ring) v += Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * k) * a;
    out[i] = Math.tanh(v * 1.5) * 0.7;
  }
  return sound.samples(out, R, 'bat');
}

const _v = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _face = new THREE.Vector3(FX, 0, FZ), _side = new THREE.Vector3(RX, 0, RZ);
const _ax = new THREE.Vector3(1, 0, 0), _az = new THREE.Vector3(0, 0, 1);

export class CricketPlay {
  constructor({ scene, cm, cameraSystem, notice, soundOn, onChange }) {
    this.scene = scene;
    this.cm = cm;
    this.cameraSystem = cameraSystem;
    this.notice = notice;
    this.soundOn = soundOn;
    this.onChange = onChange;
    this.on = null; // the innings being played
    this.ground = new CricketGround(scene);
    this.knock = knockSound();
    this.build();
  }

  build() {
    const g = this.group = new THREE.Group();
    g.name = 'CricketPlay';
    g.visible = false;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 16, 12), new THREE.MeshStandardNodeMaterial({ color: 0x9e1b1b, roughness: 0.45, emissive: 0x3a0808 }));
    this.ball.castShadow = true;
    // the bat: a rubber-gripped handle and a flat willow blade, from the hands along +Y, its face toward +Z
    const bat = this.bat = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.32, 10).translate(0, 0.1, 0), new THREE.MeshStandardNodeMaterial({ color: 0x2b2b2e, roughness: 0.8 }));
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.56, 0.04).translate(0, 0.54, 0), new THREE.MeshStandardNodeMaterial({ color: 0xe0c48e, roughness: 0.6 }));
    handle.castShadow = blade.castShadow = true;
    bat.add(handle, blade);
    g.add(this.ball, bat);
    this.scene.add(g);
    // the bowler: drawn as the pedestrians are, in a crowd of one, in the scene only while there's a game
    this.crowd = new PersonCrowd(1, { farDistance: Infinity });
    this.root = new THREE.Object3D(); // where the bowler stands to bowl (PersonRig.perch)
    // runs, wickets, balls left and the target, in golf's words line (style.css .golf-line)
    const line = this.line = document.createElement('div');
    line.className = 'golf-line';
    line.innerHTML = '<div class="golf-words"></div>';
    document.body.appendChild(line);
    this.words = line.firstChild;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    // (the people's geometry is shared by every crowd: only the material is this one's)
    for (const m of this.crowd.meshes) { m.removeFromParent(); m.material.dispose(); }
    this.ground.dispose();
    this.line.remove();
    this.on = null;
    if (this.cameraSystem.override === this.camHook) this.cameraSystem.override = null;
    const p = this.cm.entities.person;
    if (p.wicket) p.wicket = null;
  }

  get active() { return !!this.on; }

  // on foot at the batting end's popping crease
  spotNear(x, z) { const [cx, cz] = at(POPPING, 0); return Math.hypot(x - cx, z - cz) < 4; }

  start() {
    const p = this.cm.entities.person;
    // at the crease, side on: their left toward the bowler, facing the off side
    const [x, z] = at(BAT.a, BAT.b), y = Math.max(this.cm.getGroundHeight(x, z, 'person'), turf(x, z) - 0.02);
    const h = Math.atan2(RX, RZ);
    p.position.set(x, y, z);
    p.heading = h;
    p.speed = p.verticalVel = 0;
    p.wicket = { pose: { hip: [0, 0.95, -0.04], shoulder: [0, 1.45, 0.06], hand: [0, 1.1, 0.3], foot: [0.25, 0.07, 0], standing: true, hands: [[0, 0, 0], [0, 0, 0]] } };
    this.on = { runs: 0, wickets: 0, balls: 0, target: 15 + Math.floor(random() * 11), phase: 'wait', t: 3, over: false,
      held: true, swung: false, swingT: 0, follow: false, fall: null, at: { x, y, z, h },
      ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, bowler: { a: MARK, mode: 'mark', t: 0 } };
    // the bowler, someone different each game, in whites too
    this.bowler = new PersonRig({ seed: 100 + random() * 900, scale: 0.94 + random() * 0.12, female: random() < 0.3, girth: 0.92 + random() * 0.18, hair: random() * 0.5 });
    this.bowler.setStyle(PERSON_STYLE.WHITES);
    for (const m of this.crowd.meshes) this.scene.add(m);
    this.ground.reset();
    this.pose(0);
    this.group.visible = true;
    this.ball.visible = false;
    this.line.classList.add('show');
    this.camHook = this.camHook || ((dt, pos, look) => this.camera(dt, pos, look));
    this.cameraSystem.override = this.camHook;
    this.notice(`Pickup cricket · ${this.on.target} to win from two overs, with 3 wickets`, 3);
    log(`[cricket] playing at Fuller Park, target ${this.on.target}`);
    this.say();
    this.onChange?.();
  }

  quit(words) {
    if (!this.on) return;
    const p = this.cm.entities.person;
    if (p.wicket) {
      p.wicket = null;
      if (p.rig) p.rig.placed = false;
    }
    this.on = null;
    this.bowler = null;
    for (const m of this.crowd.meshes) m.removeFromParent();
    this.ground.reset();
    this.group.visible = false;
    this.line.classList.remove('show');
    if (this.cameraSystem.override === this.camHook) { this.cameraSystem.override = null; this.cameraSystem.followEntity = null; }
    if (words) this.notice(words, 5);
    log('[cricket] stopped playing');
    this.onChange?.();
  }

  // the innings over: the target made, all out or the balls bowled; the best score kept
  final() {
    const o = this.on, left = WICKETS - o.wickets, best = load('cricketBest');
    const result = o.runs >= o.target ? `You win by ${left} ${left === 1 ? 'wicket' : 'wickets'}`
      : o.runs === o.target - 1 ? 'A tie' : `You lose by ${o.target - 1 - o.runs} ${o.target - 1 - o.runs === 1 ? 'run' : 'runs'}`;
    let note = '';
    if (!Number.isFinite(best) || o.runs > best) { save('cricketBest', o.runs); if (Number.isFinite(best)) note = ' · a new best'; }
    else note = ` · best ${best}`;
    this.quit(`${result} · ${o.runs} for ${o.wickets}${note}`);
  }

  // the bowler starts in from the mark, the stumps stood up again
  runIn() {
    const o = this.on;
    o.phase = 'run';
    o.bowler.mode = 'run';
    o.swung = o.follow = false;
    o.swingT = 0;
    o.fall = null;
    this.ground.reset();
    this.ball.visible = true;
  }

  // the ball leaves the bowler's hand for a spot on the strip, at a random length, line and pace
  release() {
    const o = this.on, b = o.ball;
    this.bowler.handAt(1, _v);
    const [a0, b0] = local(_v.x, _v.z);
    const speed = 22 + random() * 8, line = -0.25 + random() * 0.75, length = 2.4 + random() * 5;
    // (straight from the hand to the line it passes the stumps on)
    const [tx, tz] = at(length, b0 + (line - b0) * (a0 - length) / a0), ty = turf(tx, tz) + BALL_R;
    const T = Math.hypot(tx - _v.x, tz - _v.z) / speed;
    b.x = _v.x; b.y = _v.y; b.z = _v.z;
    b.vx = (tx - b.x) / T; b.vz = (tz - b.z) / T; b.vy = (ty - b.y) / T + 4.9 * T;
    // when it reaches the bat: off the pitch it keeps its line's speed down the strip, and moves off the seam across it
    o.T = T + (length - HIT) / (speed * BOUNCE.keep);
    o.seam = (random() - 0.5) * 1.6;
    o.phase = 'ball'; o.t = 0;
    o.bounced = o.past = false;
    o.contact = null;
  }

  // the ball bowled, down the strip: its bounce, the bat meeting it, or past the bat to the stumps or the keeper
  deliver(dt) {
    const o = this.on, b = o.ball;
    b.vy -= 9.8 * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    const g = turf(b.x, b.z) + BALL_R;
    if (b.y < g) {
      b.y = g;
      b.vy = Math.abs(b.vy) * BOUNCE.up;
      if (!o.bounced) {
        o.bounced = true;
        b.vx = b.vx * BOUNCE.keep + RX * o.seam; b.vz = b.vz * BOUNCE.keep + RZ * o.seam;
      }
    }
    if (o.contact !== null && o.t >= o.T) return this.hit(o.contact);
    const [a, s] = local(b.x, b.z);
    if (!o.past && a <= 0) {
      o.past = true;
      if (Math.abs(s) < STUMPS.half && b.y - turf(b.x, b.z) < STUMPS.top) return this.bowled();
    }
    if (a < -1.5) {
      // into the keeper's gloves
      this.ball.visible = false;
      this.settle(0, o.swung ? 'Played and missed' : 'Left alone');
    }
  }

  bowled() {
    const o = this.on, b = o.ball;
    // the stumps knocked back, each its own way; the ball on, slowed
    o.fall = { t: 0, tip: [0, 1, 2].map(() => 0.9 + random() * 0.5), lean: [0, 1, 2].map(() => (random() - 0.5) * 0.6) };
    b.vx *= 0.3; b.vy = 1; b.vz *= 0.3;
    if (this.soundOn()) sound.play(this.knock, { volume: 0.5, pitch: 1.7 });
    rumble(0, 0.4, 0.2, 0.15);
    this.settle('out', 'Bowled!');
  }

  // the bat meets the ball: e is how early (< 0) or late the swing was
  hit(e) {
    const o = this.on, b = o.ball, k = this.cm.keys;
    const q = 1 - Math.abs(e) / WINDOW, aim = (Number(k.right) || 0) - (Number(k.left) || 0);
    let ang, v, launch;
    o.edge = q < 0.3;
    o.weak = false;
    if (o.edge) {
      // off the edge, fine behind: late to the off side, early to the leg
      ang = Math.sign(e) * (2.3 + random() * 0.6);
      v = 9 + random() * 12;
      launch = (-5 + random() * 30) * DEG;
    } else {
      // early to the leg side, late to the off, and aimed; met well it's hit hard, now and then in the air, met poorly
      // sometimes skied
      ang = (e / WINDOW) * 1.2 + aim * 0.45 + (random() - 0.5) * 0.2;
      v = 12 + 22 * q;
      if (q > 0.75 && random() < 0.45) launch = (16 + random() * 20) * DEG;
      else if (q < 0.55 && random() < 0.4) { o.weak = true; v *= 0.75; launch = (35 + random() * 30) * DEG; }
      else launch = random() * 8 * DEG;
    }
    const dx = FX * Math.cos(ang) + RX * Math.sin(ang), dz = FZ * Math.cos(ang) + RZ * Math.sin(ang);
    b.vx = dx * v * Math.cos(launch); b.vz = dz * v * Math.cos(launch); b.vy = v * Math.sin(launch);
    o.ang = ang;
    o.phase = 'hit'; o.hang = 0; o.landed = false; o.follow = true;
    o.camDir = Math.atan2(b.vz, b.vx);
    if (this.soundOn()) sound.play(this.knock, { volume: 0.4 + 0.5 * q, pitch: 0.95 + random() * 0.1 });
    rumble(0, 0.3, 0.5 * q, 0.1);
    log(`[cricket] hit ${Math.round(v * 2.237)} mph, ${Math.round(launch / DEG)}° up, ${Math.round(ang / DEG)}° from straight (${Math.round(e * 1000)} ms ${e < 0 ? 'early' : 'late'})`);
  }

  // the ball through the air and along the grass: drag and gravity, bouncing, then rolling. While it's in play, coming
  // down (caught or not), the rope, or where it stops decide the ball
  fly(dt) {
    const o = this.on, b = o.ball;
    o.hang = (o.hang || 0) + dt;
    const n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) {
      const v = Math.hypot(b.vx, b.vy, b.vz), kd = AIR_K * v;
      b.vx -= kd * b.vx * h; b.vz -= kd * b.vz * h; b.vy -= (kd * b.vy + 9.8) * h;
      const r0 = Math.hypot(b.x - PITCH.x, b.z - PITCH.z);
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      if (o.phase === 'hit' && r0 < PITCH.boundary && Math.hypot(b.x - PITCH.x, b.z - PITCH.z) >= PITCH.boundary) {
        if (o.landed) this.settle(4, `Four to ${place(o.ang)}`);
        else this.settle(6, `Six over ${place(o.ang)}!`);
      }
      const g = turf(b.x, b.z) + BALL_R;
      if (b.y > g) continue;
      b.y = g;
      if (!o.landed) {
        o.landed = true;
        if (o.phase === 'hit' && this.caught()) return;
      }
      if (b.vy < -1.5) { b.vy *= -0.4; b.vx *= 0.75; b.vz *= 0.75; continue; }
      // rolling, slowed by the park's grass (longer than a cricket outfield's)
      b.vy = 0;
      const sp = Math.hypot(b.vx, b.vz), slow = 6 * h;
      if (sp <= slow) b.vx = b.vz = 0;
      else { b.vx *= 1 - slow / sp; b.vz *= 1 - slow / sp; }
    }
    if (o.phase === 'hit' && ((o.landed && Math.hypot(b.vx, b.vy, b.vz) < 0.3) || o.hang > 8)) {
      const d = Math.hypot(...local(b.x, b.z)), runs = d < 6 ? 0 : d < 20 ? 1 : 2;
      this.settle(runs, runs ? `${runs} ${runs === 1 ? 'run' : 'runs'} to ${place(o.ang)}` : 'No run');
    }
  }

  // where a ball in the air first comes down, by rule while there are no fielders: up a long time mostly caught (a
  // mis-hit more than a full-blooded one), an edge carrying often, a flatter one now and then
  caught() {
    const o = this.on, b = o.ball;
    const chance = o.hang > 2 ? (o.weak ? 0.85 : 0.45) : o.edge && o.hang > 0.5 ? 0.55 : o.hang > 1.1 ? 0.15 : 0;
    if (random() >= chance) return false;
    b.vx = b.vy = b.vz = 0;
    this.ball.visible = false;
    this.settle('out', o.edge ? (o.ang > 0 ? 'Caught at slip' : 'Caught behind') : `Caught at ${place(o.ang)}`);
    return true;
  }

  // a ball done: its runs or a wicket, and whether the innings is over
  settle(kind, words) {
    const o = this.on;
    o.balls++;
    if (kind === 'out') o.wickets++;
    else o.runs += kind;
    o.over = o.runs >= o.target || o.wickets >= WICKETS || o.balls >= BALLS;
    const need = o.target - o.runs, left = BALLS - o.balls;
    if (!o.over) words += ` · ${need} to win from ${left} ${left === 1 ? 'ball' : 'balls'}`;
    o.phase = 'wait';
    o.t = 2.5;
    this.notice(words, 2.4);
    log(`[cricket] ${words}`);
    this.say();
  }

  say() {
    const o = this.on, left = BALLS - o.balls;
    const text = `${o.runs} for ${o.wickets} · ${left} ${left === 1 ? 'ball' : 'balls'} left · Target ${o.target}`;
    if (this.words.textContent !== text) this.words.textContent = text;
  }

  // the bowler: in from the mark, the arm over, a few steps on, and a jog back to the mark to turn and come again
  moveBowler(dt) {
    const o = this.on, w = o.bowler, rig = this.bowler;
    if (w.mode === 'bowl') {
      w.t += dt;
      const phi = Math.min(1, w.t / DELIVER);
      const [x, z] = at(w.a, BOWL.b);
      this.root.position.set(x, turf(x, z), z);
      this.root.rotation.set(0, IN, 0);
      rig.perch(this.root, this.bowlPose(phi));
      if (phi >= 0.5 && o.phase === 'run') this.release();
      if (phi >= 1) { w.mode = 'through'; w.t = 0.8; }
    } else {
      if (w.mode === 'run' && (w.a -= RUN * dt) <= BOWL.a) { w.a = BOWL.a; w.mode = 'bowl'; w.t = 0; }
      else if (w.mode === 'through') {
        w.a -= 4 * Math.max(0, w.t / 0.8) * dt;
        if ((w.t -= dt) <= 0) w.mode = 'back';
      } else if (w.mode === 'back' && (w.a += BACK * dt) >= MARK) { w.a = MARK; w.mode = 'mark'; w.t = 1; }
      else if (w.mode === 'mark') w.t -= dt;
      const [x, z] = at(w.a, BOWL.b);
      rig.update(dt, x, z, w.mode === 'back' ? OUT : IN, lawn);
    }
    this.crowd.begin();
    this.crowd.add(rig, 0);
    this.crowd.end();
  }

  // the bowler's pose for perch, phi through the delivery (DELIVERY)
  bowlPose(phi) {
    const u = phi < 0.5 ? phi * 2 : phi * 2 - 1, s = u * u * (3 - 2 * u), A = DELIVERY[phi < 0.5 ? 0 : 1], B = DELIVERY[phi < 0.5 ? 1 : 2];
    const p = this.bowlP || (this.bowlP = { hip: [0, 0.95, 0], shoulder: [0, 1.45, 0], hand: [0, 1.1, 0.3], foot: [0.16, 0.07, 0], standing: true, hands: [[0, 0, 0], [0, 0, 0]] });
    for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) p.hands[k][i] = A.hands[k][i] + (B.hands[k][i] - A.hands[k][i]) * s;
    p.shoulder[2] = A.lean + (B.lean - A.lean) * s;
    return p;
  }

  // the batting end's stumps knocked over: each stump tipped back about its foot, the bails flying off behind
  topple(dt) {
    const f = this.on.fall;
    if (!f || f.t >= 0.7) return;
    f.t = Math.min(0.7, f.t + dt);
    this.ground.stumps[0].children.forEach((c, i) => {
      const home = c.userData.home;
      if (i < 3) {
        const u = Math.min(1, f.t * 5);
        c.quaternion.copy(home.quaternion).multiply(_q.setFromAxisAngle(_ax, -f.tip[i] * u)).multiply(_q2.setFromAxisAngle(_az, f.lean[i] * u));
      } else {
        c.position.set(home.position.x + (i === 3 ? -0.6 : 0.6) * f.t, Math.max(0.01, home.position.y + 2.4 * f.t - 4.9 * f.t * f.t), home.position.z - 2.2 * f.t);
        c.quaternion.copy(home.quaternion).multiply(_q.setFromAxisAngle(_ax, -9 * f.t));
      }
    });
  }

  // the batter's pose and the bat in their hands, phi through the shot (SHOT)
  pose(phi) {
    const p = this.cm.entities.person;
    let i = 0;
    while (i < SHOT.length - 2 && phi > SHOT[i + 1].at) i++;
    const A = SHOT[i], B = SHOT[i + 1], u = Math.min(1, (phi - A.at) / (B.at - A.at)), s = u * u * (3 - 2 * u);
    const hands = A.hands.map((x, k) => x + (B.hands[k] - x) * s);
    const turn = A.turn + (B.turn - A.turn) * s, lift = A.lift + (B.lift - A.lift) * s;
    const dir = [Math.sin(turn) * Math.cos(lift), Math.sin(lift), Math.cos(turn) * Math.cos(lift)];
    const g = p.wicket.pose;
    // both hands on the handle, one above the other
    for (let k = 0; k < 3; k++) { g.hands[0][k] = hands[k]; g.hands[1][k] = hands[k] + dir[k] * 0.09; }
    // the bat, from the hands, into the world, its face turned toward the bowler as far as it points
    const h = p.heading, sn = Math.sin(h), cs = Math.cos(h);
    this.bat.position.set(p.position.x + hands[0] * cs + hands[2] * sn, p.position.y + hands[1], p.position.z - hands[0] * sn + hands[2] * cs);
    _y.set(dir[0] * cs + dir[2] * sn, dir[1], -dir[0] * sn + dir[2] * cs).normalize();
    _x.crossVectors(_y, Math.abs(_y.dot(_face)) > 0.95 ? _side : _face).normalize();
    _z.crossVectors(_x, _y);
    this.bat.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  }

  update(dt) {
    const o = this.on;
    if (!o) return;
    const cm = this.cm, p = cm.entities.person, k = cm.keys;
    // another way of getting about, a teleport or a fall ends the game; a nudge only puts them back at the crease
    if (cm.activeMode !== 'person' || p.fallen || p.onBus || p.chute) return this.quit();
    const off = Math.hypot(p.position.x - o.at.x, p.position.z - o.at.z);
    if (off > 6) return this.quit();
    if (off > 0.05) { p.position.set(o.at.x, o.at.y, o.at.z); p.heading = o.at.h; p.speed = p.verticalVel = 0; }
    // swing: one press a ball, met or missed by its timing
    const pressed = !!k.up && !o.held;
    o.held = !!k.up;
    if (o.phase === 'ball') {
      o.t += dt;
      if (pressed && !o.swung) {
        o.swung = true;
        const e = o.t + SWING - o.T;
        o.contact = Math.abs(e) < WINDOW ? e : null;
      }
      this.deliver(dt);
    } else if (o.phase === 'hit') this.fly(dt);
    else if (o.phase === 'wait') {
      if (this.ball.visible) this.fly(dt);
      if ((o.t -= dt) <= 0) {
        if (o.over) return this.final();
        if (o.bowler.mode === 'mark' && o.bowler.t <= 0) this.runIn();
      }
    }
    this.moveBowler(dt);
    this.topple(dt);
    const b = o.ball;
    // (the ball in the bowler's hand till it's let go)
    if (o.phase === 'run') { this.bowler.handAt(1, _v); b.x = _v.x; b.y = _v.y; b.z = _v.z; }
    if (o.swung) o.swingT += dt;
    this.pose(o.swung ? Math.min(1, o.swingT / (2 * SWING)) : 0);
    // the ball, a little bigger far off so it can still be followed
    this.ball.position.set(b.x, b.y, b.z);
    this.ball.scale.setScalar(Math.max(1, Math.min(4, this.cameraSystem.camera.position.distanceTo(this.ball.position) / 12)));
  }

  // the camera: behind the batter looking down the pitch at the bowler, then after the ball once it's hit
  camera(dt, pos, look) {
    const o = this.on;
    if (!o) return false;
    const b = o.ball;
    if (o.follow) {
      if (Math.hypot(b.vx, b.vz) > 0.5) o.camDir = Math.atan2(b.vz, b.vx);
      const cx = Math.cos(o.camDir), cz = Math.sin(o.camDir), px = b.x - cx * 12, pz = b.z - cz * 12;
      pos.set(px, Math.max(turf(px, pz) + 3, b.y + 2.5), pz);
      look.set(b.x + cx * 3, b.y, b.z + cz * 3);
      return 2.4;
    }
    const [px, pz] = at(-6.5, 0), [lx, lz] = at(PITCH.length, 0);
    pos.set(px, turf(px, pz) + 2.4, pz);
    look.set(lx, turf(lx, lz) + 1, lz);
    return 4;
  }
}

hot(import.meta).accept();
