// The pickup cricket ground on Fuller Park's big lawn (cricket-play.js plays on it): a tan pitch strip 20.12 m between
// the stumps and 3.05 m wide, chalked at each end with the bowling crease through the stumps, the popping crease 1.22 m
// in front of it and the two return creases; a set of stumps at each end (three stumps and two bails, each set its own
// group so a bowled ball can knock it over, and reset() stands it up again); and a thin rope round the boundary. The
// strip is one mesh laid on the ground's slope (football-fields.js); the stumps and the rope are set on the ground
// where they're built. It's always there, played on or not.
import * as THREE from 'three/webgpu';
import { log } from '../lamp-game.js';
import { setOnTerrain, groundHeight, drawOver } from './terrain.js';
import { LIFT } from './ground-lifts.js';

// The pitch's middle, the way from the batting end to the bowling end (atan2(dx, dz)), the length between the stumps
// and the boundary's radius round the middle. It lies a little west of north, along the park's soccer fields: the lawn
// runs open that way between the soccer field to the east and the trees to the west, and batting from the south end,
// nearest the parking and the pool, the ball's hit north, away from both.
export const PITCH = { x: 1634, z: -954, heading: -3.11, length: 20.12, boundary: 35 };

const HALF_WIDTH = 1.525, RUN_OFF = 2.5; // the strip: 3.05 m wide, and how far it runs on past the stumps
const POPPING = 1.22, RETURN = 1.32, POPPING_HALF = 1.83, CHALK = 0.05;
const STUMP_H = 0.711, STUMP_R = 0.0175, STUMPS_HALF = 0.2286 / 2 - 0.0175, BAIL = 0.1095;
const ROPE_R = 0.03;

// the pitch's frame: (a, b) is a metres from the middle toward the bowling end and b across it
const FX = Math.sin(PITCH.heading), FZ = Math.cos(PITCH.heading), RX = -FZ, RZ = FX;
const at = (a, b) => [PITCH.x + FX * a + RX * b, PITCH.z + FZ * a + RZ * b];
// the lawn's height (as baseball-play.js has it)
const turf = (x, z) => groundHeight(x, z) + LIFT.lawn;

// the strip and its creases, in world space on the lawn, as one vertex-coloured mesh
function stripGeometry() {
  const pos = [], col = [], tmp = new THREE.Color();
  const tri = (p0, p1, p2, y) => {
    // wound to face up
    const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    for (const p of cross < 0 ? [p0, p1, p2] : [p0, p2, p1]) { pos.push(p[0], y, p[1]); col.push(tmp.r, tmp.g, tmp.b); }
  };
  const quad = (a0, a1, b0, b1, y, hex) => {
    tmp.setHex(hex);
    const p = [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)];
    tri(p[0], p[1], p[2], y); tri(p[0], p[2], p[3], y);
  };
  const Y = LIFT.lawn, half = PITCH.length / 2;
  quad(-half - RUN_OFF, half + RUN_OFF, -HALF_WIDTH, HALF_WIDTH, Y + 0.012, 0xc4a875);
  const w = CHALK / 2, yl = Y + 0.024;
  for (const e of [-1, 1]) {
    const stumps = e * half, popping = e * (half - POPPING);
    quad(stumps - w, stumps + w, -RETURN, RETURN, yl, 0xf4f3ee);
    quad(popping - w, popping + w, -POPPING_HALF, POPPING_HALF, yl, 0xf4f3ee);
    // the return creases, from the popping crease back past the stumps
    for (const s of [-1, 1]) quad(e * (half - POPPING), e * (half + POPPING), s * RETURN - w, s * RETURN + w, yl, 0xf4f3ee);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

export class CricketGround {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    g.name = 'CricketGround';
    const strip = new THREE.Mesh(stripGeometry(), drawOver(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95 })));
    strip.name = 'CricketStrip';
    strip.receiveShadow = true;
    g.add(strip);

    // the stumps at each end: the batting end's first. Each set stands on its bowling crease facing down the pitch, its
    // local +z toward the far end and +x across, its origin at the middle stump's foot; its children are the three
    // stumps and then the two bails, each kept where it was built for reset()
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0xe8dab8, roughness: 0.6 });
    const stumpGeo = new THREE.CylinderGeometry(STUMP_R, STUMP_R, STUMP_H, 10).translate(0, STUMP_H / 2, 0);
    const bailGeo = new THREE.CylinderGeometry(0.008, 0.008, BAIL, 8).rotateZ(Math.PI / 2);
    this.stumps = [-1, 1].map((e) => {
      const set = new THREE.Group();
      set.name = e < 0 ? 'StumpsBattingEnd' : 'StumpsBowlingEnd';
      const [x, z] = at(e * PITCH.length / 2, 0);
      set.position.set(x, turf(x, z), z);
      set.rotation.y = e < 0 ? PITCH.heading : PITCH.heading + Math.PI;
      for (const sx of [-STUMPS_HALF, 0, STUMPS_HALF]) {
        const stump = new THREE.Mesh(stumpGeo, wood);
        stump.position.x = sx;
        set.add(stump);
      }
      for (const sx of [-STUMPS_HALF / 2, STUMPS_HALF / 2]) {
        const bail = new THREE.Mesh(bailGeo, wood);
        bail.position.set(sx, STUMP_H + 0.006, 0);
        set.add(bail);
      }
      set.traverse((o) => { o.castShadow = true; o.userData.home = { position: o.position.clone(), quaternion: o.quaternion.clone() }; });
      set.userData.terrain = 'set';
      g.add(set);
      return set;
    });

    // the boundary rope, lying on the grass round the middle
    const ring = [], n = Math.ceil(2 * Math.PI * PITCH.boundary);
    for (let k = 0; k < n; k++) {
      const t = (k / n) * Math.PI * 2, x = PITCH.x + Math.sin(t) * PITCH.boundary, z = PITCH.z + Math.cos(t) * PITCH.boundary;
      ring.push(new THREE.Vector3(x, turf(x, z) + ROPE_R, z));
    }
    const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring, true), n, ROPE_R, 5, true),
      new THREE.MeshStandardNodeMaterial({ color: 0xf0ede4, roughness: 0.85 }));
    rope.name = 'CricketBoundary';
    rope.castShadow = rope.receiveShadow = true;
    rope.userData.terrain = 'set';
    g.add(rope);

    scene.add(g);
    this.laid = Promise.resolve(setOnTerrain(g)).catch((error) => log(`[cricket] ground not laid: ${error?.message || error}`));
    log(`[cricket] pitch at Fuller Park (${PITCH.x}, ${PITCH.z}), boundary ${PITCH.boundary} m`);
  }

  // both sets of stumps stood up again, bails on
  reset() {
    for (const set of this.stumps) {
      set.traverse((o) => {
        const home = o.userData.home;
        o.position.copy(home.position);
        o.quaternion.copy(home.quaternion);
        o.visible = true;
      });
    }
  }

  dispose() {
    this.group.removeFromParent();
    // (the strip's laid tiles, once the laying is done)
    this.laid.then(() => this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }));
  }
}
