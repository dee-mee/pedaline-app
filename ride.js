/*
  Pedaline: the page is the ride.

  You're reading the whole engine. No three.js, no GSAP, no build step: WebGL2 and one
  82 KB file (city.bin) holding the streets, buildings, trees and hills between Kilimani
  and Sarit Centre, Nairobi. Map data © OpenStreetMap contributors (ODbL).
  Press W on the page to see the wireframe.
*/
(() => {
"use strict";
const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

/* ------------------------------------------------------------------ when not to */
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const saving = navigator.connection && navigator.connection.saveData;
if (calm || saving || !("DecompressionStream" in window)) return;
const canvas = $("#city");
const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
if (!gl) return;

/* ------------------------------------------------------------------ the route */
// Distance along the real route (m), icon, what the app says there.
const STEPS = [
  [23, "left", "Bear left onto Cotton Avenue"],
  [309, "round", "Enter the roundabout and take the 2nd exit onto Lenana Road"],
  [757, "round", "Enter the roundabout and take the 2nd exit onto Dennis Pritt Road"],
  [1150, "round", "Enter the roundabout and take the 3rd exit onto Oloiktoktok Road"],
  [2555, "round", "Enter the roundabout and take the 3rd exit onto Ring Road Kileleshwa"],
  [4337, "left", "Bear left onto Westlands Roundabout"],
  [4410, "right", "Make a sharp right onto Waiyaki Way"],
  [4469, "left", "Keep left to take Ring Road Parklands"],
  [4776, "round", "Enter Sarit Centre Roundabout and take the 4th exit"],
  [4964, "flag", "You've arrived"],
];
const PAINT = [ // words painted on the road, at a distance along the route
  [112, ["RIDE", "ON"]], [520, ["COTTON", "AVENUE"]], [1000, ["1 KM"]], [1400, ["SLOW", "DOWN"]], [2000, ["2 KM"]],
  [2640, ["RING", "ROAD"]], [3000, ["3 KM"]], [3560, ["KEEP", "GOING"]], [4000, ["4 KM"]], [4860, ["NEARLY", "THERE"]],
];
// p = scroll position, then: metres along the route, camera back / up / side, look ahead / look up, lens, time of day
const SHOTS = [
  [0.00,   62,   8.5,  2.5, -2.9,  34,  4.6, 58, 0.00],
  [0.05,   96,   9.5,  3.2, -2.4,  40,  5.0, 58, 0.00],
  [0.135, 180, 420, 560,    0,  1150,  0,   48, 0.00],
  [0.195, 240, 400, 520,    0,  1100,  0,   48, 0.02],
  [0.285, 660,  24,  10,    0,   60,   5,   58, 0.33],
  [0.40, 1130,  30,  17,    0,   46,   2,   56, 0.47],
  [0.50, 1900,  17,  6.5, -1.5,  70,  10,   60, 0.60],
  [0.61, 2700,  60,  44,    0,  120,   0,   52, 0.72],
  [0.71, 3560,  18,  5.5, 1.8,   70,  10,   62, 0.84],
  [0.785, 4250, 17,  4.4,   0,   60,   9,   64, 0.92],
  [0.862, 4362, 16,  4.2,   0,   50,   8,   64, 0.94],
  [0.905, 4500, 14,  4.6,   0,   44,   6,   62, 0.96],
  [0.955, 4949, 24,  13,    0,   10,   4,   54, 1.00],
  [1.00, 4960, 520, 620,    0,    0,   0,   46, 1.00],
];
const LEN = SHOTS[0].length;
function shot(p) {
  let i = 0;
  while (i < SHOTS.length - 2 && p > SHOTS[i + 1][0]) i++;
  const a = SHOTS[i], b = SHOTS[i + 1], h = b[0] - a[0], t = clamp((p - a[0]) / h), out = [p];
  const A = SHOTS[i - 1] || a, B = SHOTS[i + 2] || b;
  for (let k = 1; k < LEN; k++) {
    if (k === 2 || k === 3) { out[k] = Math.exp(mix(Math.log(a[k]), Math.log(b[k]), smooth(t))); continue; } // zoom feels even in log space
    if (k !== 1) { out[k] = mix(a[k], b[k], smooth(t)); continue; }
    // distance: monotone cubic, so the bike never stops dead or rolls backwards
    const d = (b[k] - a[k]) / h, dA = a === A ? d : (a[k] - A[k]) / (a[0] - A[0]), dB = b === B ? d : (B[k] - b[k]) / (B[0] - b[0]);
    const m0 = dA * d > 0 ? 2 * dA * d / (dA + d) : 0, m1 = dB * d > 0 ? 2 * dB * d / (dB + d) : 0, t2 = t * t, t3 = t2 * t;
    out[k] = (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * h * m1;
  }
  return out;
}

/* ------------------------------------------------------------------ light, from before dawn to day */
// sky top, horizon, sunlight, shade, ground, sun height, sun bearing, how lit the windows are
const LIGHT = [
  [0.00, [.018, .030, .080], [.105, .125, .235], [.20, .25, .42], [.070, .090, .170], [.16, .19, .29], 34, 250, 1.0],
  [0.20, [.060, .095, .235], [.800, .400, .260], [1.05, .46, .22], [.170, .180, .310], [.42, .38, .44], 5, 100, .85],
  [0.36, [.300, .450, .700], [1.00, .740, .520], [1.25, .78, .46], [.370, .410, .540], [.74, .66, .61], 13, 104, .30],
  [0.60, [.330, .580, .860], [.960, .930, .860], [1.22, 1.02, .78], [.500, .560, .680], [.86, .82, .75], 27, 122, .00],
  [1.00, [.300, .580, .900], [.930, .950, .960], [1.15, 1.04, .88], [.550, .600, .700], [.86, .84, .80], 40, 132, .00],
];
function light(t) {
  let i = 0;
  while (i < LIGHT.length - 2 && t > LIGHT[i + 1][0]) i++;
  const a = LIGHT[i], b = LIGHT[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]));
  const m = (j) => Array.isArray(a[j]) ? a[j].map((v, n) => mix(v, b[j][n], k)) : mix(a[j], b[j], k);
  // the moon sets and the sun rises somewhere else: dim the light while it swaps sides
  let el = m(6), az = m(7), sun = m(3);
  if (i === 0) { const s = k < .5 ? a : b; el = s[6]; az = s[7]; const f = Math.abs(k - .5) * 2; sun = s[3].map((v) => v * f); }
  el *= Math.PI / 180; az *= Math.PI / 180;
  return { top: m(1), hor: m(2), sun, amb: m(4), gnd: m(5), dir: [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), Math.sin(el)], win: m(8) };
}

/* ------------------------------------------------------------------ small maths */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function look(eye, at, up = [0, 0, 1]) {
  const f = norm(sub(at, eye)), s = norm(cross(f, up)), u = cross(s, f);
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1]);
}
function persp(fov, asp, n, f) {
  const t = 1 / Math.tan(fov * Math.PI / 360);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
}
const ortho = (r, n, f) => new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ------------------------------------------------------------------ shaders */
const COMMON = `#version 300 es
precision highp float; precision highp sampler2DShadow;
uniform mat4 uVP, uSVP; uniform vec3 uEye, uTop, uHor, uSun, uAmb, uGnd, uDir; uniform vec4 uFog; uniform float uWin, uT, uAt; uniform vec4 uBike; uniform vec2 uHead;
uniform sampler2DShadow uShadow;`;
const FRAG = COMMON + `
out vec4 o;
vec3 sky(vec3 d){
  float h=max(d.z,0.); vec3 c=mix(uHor,uTop,pow(clamp(h*1.55,0.,1.),.62));
  float s=max(dot(d,uDir),0.); float low=1.-smoothstep(0.,.5,uDir.z);
  return c+uSun*(pow(s,5.)*.16*low+pow(s,90.)*.35*low);
}
float shade(vec3 p,vec3 n){
  vec4 q=uSVP*vec4(p+n*.5,1.); vec3 c=q.xyz*.5+.5;
  if(c.x<.01||c.y<.01||c.x>.99||c.y>.99||c.z>1.) return 1.;
  float e=.0009,z=c.z-.0006;
  return (texture(uShadow,vec3(c.xy+vec2(-e,-e*.4),z))+texture(uShadow,vec3(c.xy+vec2(e*.4,-e),z))+texture(uShadow,vec3(c.xy+vec2(e,e*.4),z))+texture(uShadow,vec3(c.xy+vec2(-e*.4,e),z)))*.25;
}
vec3 lit(vec3 alb,vec3 p,vec3 n,float ao){
  float d=max(dot(n,uDir),0.); if(d>0.) d*=shade(p,n);
  vec3 l=uAmb*(.72+.28*n.z)*ao+uSun*d+uHor*.10*max(0.,-n.z*.5+.5);
  // the bike's own front light, while it's dark
  vec2 r=p.xy-uBike.xy; float a=dot(r,uHead), b=dot(r,vec2(-uHead.y,uHead.x));
  float beam=smoothstep(1.,5.,a)*exp(-a*.075)*exp(-b*b/(1.2+a*a*.07))*smoothstep(7.,0.,abs(p.z-uBike.z));
  l+=vec3(1.,.86,.62)*beam*1.9*uWin;
  return alb*l;
}
void done(vec3 c,vec3 p,float a){
  vec3 v=p-uEye; float d=length(v); float f=1.-exp(-pow(d*uFog.x,1.7));
  c=mix(c,sky(v/d*vec3(1.,1.,.35)),f);
  c=c*(1.+c*.12)/(1.+c*.28); c=pow(c,vec3(.80));
  float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)-.5;
  o=vec4(c+g/170.,a);
}
float h1(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
`;
const SRC = {
  sky: [`
out vec3 vD; uniform mat4 uInv;
void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.; vec4 a=uInv*vec4(p,1.,1.); vD=a.xyz/a.w-uEye; gl_Position=vec4(p,1.,1.);}`, `
in vec3 vD;
void main(){vec3 d=normalize(vD); vec3 c=sky(d);
  float s=dot(d,uDir); c+=uSun*smoothstep(.99965,.9999,s)*1.3;
  if(uWin>.5&&d.z>0.){vec2 g=d.xy/(d.z+.35)*95.; vec2 i=floor(g); float r=h1(i+9.); vec2 q=fract(g)-.5-vec2(h1(i)-.5,h1(i+3.)-.5)*.7; c+=step(.93,r)*smoothstep(.07,.0,length(q))*(uWin-.5)*smoothstep(.04,.4,d.z)*vec3(.9,.95,1.)*(.5+.5*h1(i+5.));}
  c=c*(1.+c*.12)/(1.+c*.28); c=pow(c,vec3(.80)); float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)-.5; o=vec4(c+g/170.,1.);}`],
  ground: [`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; out vec3 vP,vN;
void main(){vP=aP;vN=aN;gl_Position=uVP*vec4(aP,1.);}`, `
in vec3 vP,vN;
void main(){done(lit(uGnd*.92,vP,normalize(vN),1.),vP,1.);}`],
  road: [`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aU; out vec3 vP,vU;
void main(){vP=aP;vU=aU;gl_Position=uVP*vec4(aP,1.);}`, `
in vec3 vP,vU;
void main(){
  float w=vU.z, e=w-abs(vU.x), px=fwidth(vU.x)+.001;
  vec3 c=mix(uGnd,vec3(dot(uGnd,vec3(.333))),.6)*mix(.62,.46,smoothstep(3.,6.,w))*vec3(.97,1.,1.05); float m=0.;
  if(w>3.9){ float f=smoothstep(1.2,.2,px);
    m=max(m,smoothstep(.13+px,.13,abs(vU.x))*step(fract(vU.y/9.),.45)*f);
    m=max(m,smoothstep(.10+px,.10,abs(e-.45))*.75*f); }
  c=mix(c,vec3(.95),m*.62);
  float lampd=(fract(vU.y/34.)-.5)*34., big=smoothstep(2.4,6.,w);
  vec3 lamp=vec3(1.,.60,.27)*uWin*(exp(-lampd*lampd/46.)*mix(.16,.34,big)*(1.-uFog.y)+uFog.y*(mix(.55,2.6,big)+exp(-lampd*lampd/20.)*1.8));
  done(lit(c,vP,vec3(0,0,1),1.)+lamp,vP,smoothstep(0.,px*1.2,e));}`],
  route: [`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aU; out vec3 vP,vU;
uniform float uGrow;
void main(){vU=aU; vP=aP; vP.xy+=vec2(aU.x<0.?-1.:1.)*0.; gl_Position=uVP*vec4(vP,1.);}`, `
in vec3 vP,vU; uniform float uDraw;
void main(){
  float px=fwidth(vU.x)+.001, a=smoothstep(0.,px*1.2,vU.z-abs(vU.x)), s=vU.y;
  if(s>uDraw) discard;
  vec3 hot=vec3(1.,.245,.045), was=vec3(.16,.36,.95);
  vec3 c=mix(was,hot,smoothstep(uAt-.6,uAt+.6,s));
  float ar=fract((s-abs(vU.x)*-1.-uT*5.)/14.); float near=smoothstep(130.,20.,s-uAt)*step(uAt+3.,s);
  c=mix(c,vec3(1.,.72,.5),smoothstep(.0,.02,ar)*smoothstep(.13,.11,ar)*near*.85);
  c+=hot*smoothstep(40.,0.,uDraw-s)*step(uDraw,4940.)*1.2;
  vec3 l=c*mix(1.0,1.22,uWin); l*=mix(1.,.98+.30*shade(vP,vec3(0,0,1)),1.-uWin);
  done(l,vP,a);}`],
  paint: [`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aU; out vec3 vP,vU;
void main(){vP=aP;vU=aU;gl_Position=uVP*vec4(aP,1.);}`, `
in vec3 vP,vU; uniform sampler2D uTex;
void main(){float a=texture(uTex,vU.xy).a; float wear=.80+.2*h1(floor(vP.xy*9.)); if(a<.02)discard;
  done(lit(vec3(1.02),vP,vec3(0,0,1),1.)+vec3(.85)*uWin,vP,a*wear);}`],
  block: [`
layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in vec3 aU; out vec3 vP,vU; out vec4 vN;
void main(){vP=aP;vN=aN;vU=aU;gl_Position=uVP*vec4(aP,1.);}`, `
in vec3 vP,vU; in vec4 vN;
void main(){
  vec3 n=normalize(vN.xyz); float r=vN.w; float hgt=vU.z;
  vec3 alb=mix(vec3(.90,.885,.86),vec3(.97,.965,.95),fract(r*7.)); alb=mix(alb,vec3(.90,.82,.74),step(.86,r)*.6);
  float ao=1.; vec3 glow=vec3(0.);
  if(n.z>.5){ alb*=.96; }
  else if(hgt>0.){
    ao=mix(.62,1.,smoothstep(0.,7.,vU.y));
    vec2 cell=vec2(vU.x/3.1,vU.y/3.2), id=floor(cell), f=fract(cell); vec2 w=fwidth(cell);
    float far=smoothstep(.9,.30,max(w.x,w.y));
    float win=smoothstep(.22-w.x,.22+w.x,f.x)*smoothstep(.80+w.x,.80-w.x,f.x)*smoothstep(.28-w.y,.28+w.y,f.y)*smoothstep(.78+w.y,.78-w.y,f.y);
    win*=step(vU.y,hgt-.4); win=mix(.29,win,far);
    float k=h1(id+floor(r*97.)*13.), on=step(.66,k);
    on=mix(.34,on,far);
    alb=mix(alb,vec3(.50,.56,.63),win*.42*(1.-uWin*.5));
    glow=mix(vec3(1.,.60,.25),vec3(1.,.84,.58),fract(k*31.))*win*on*uWin*(1.15+uFog.y*2.2);
    alb*=mix(1.,1.07,smoothstep(hgt-.5,hgt-.3,vU.y));
  }
  done(lit(alb,vP,n,ao)+glow,vP,1.);}`],
  tree: [`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aI; layout(location=3) in vec2 aK; out vec3 vP,vN,vC;
void main(){float c=cos(aK.x*40.),s=sin(aK.x*40.); mat2 m=mat2(c,s,-s,c); vec3 p=aP*aI.w; p.xy=m*p.xy; p.xy+=vec2(sin(uT*1.1+aK.x*60.),cos(uT*.9+aK.x*50.))*.022*p.z*step(2.,p.z);
  vP=p+aI.xyz; vN=vec3(m*aN.xy,aN.z);
  vec3 g=mix(vec3(.36,.47,.30),vec3(.55,.62,.38),fract(aK.x*9.)); vec3 j=mix(vec3(.47,.36,.78),vec3(.64,.51,.90),fract(aK.x*7.));
  vC=aP.z<1.9&&abs(aP.x)<.3?vec3(.42,.35,.31):mix(g,j,aK.y)*(.80+.2*smoothstep(2.,6.,aP.z)); gl_Position=uVP*vec4(vP,1.);}`, `
in vec3 vP,vN,vC; void main(){vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); n=normalize(mix(n,normalize(vN),.35)); done(lit(vC,vP,n,.95)+vC*uSun*.14,vP,1.);}`],
  solid: [`
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; uniform mat4 uM; out vec3 vP,vN;
void main(){vec4 w=uM*vec4(aP,1.); vP=w.xyz; vN=mat3(uM)*aN; gl_Position=uVP*w;}`, `
in vec3 vP,vN; uniform vec4 uC; void main(){done(lit(uC.rgb,vP,normalize(vN),1.)+uC.rgb*uC.a,vP,1.);}`],
};
const DEPTH = `#version 300 es
precision mediump float; void main(){}`;
function compile(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); p[t] = h;
  }
  gl.linkProgram(p); return p;
}
const NAMES = "uVP uSVP uEye uTop uHor uSun uAmb uGnd uDir uFog uWin uT uAt uBike uHead uShadow uInv uM uC uTex uDraw".split(" ");
const prog = {};
for (const k in SRC) prog[k] = { p: compile(COMMON + SRC[k][0], FRAG + SRC[k][1]) };
for (const k of ["block", "tree", "solid"]) prog[k + "D"] = { p: compile(COMMON + SRC[k][0], DEPTH) };
function ready() {
  for (const k in prog) {
    const { p } = prog[k];
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(k + ": " + (gl.getShaderInfoLog(p[gl.VERTEX_SHADER]) || "") + (gl.getShaderInfoLog(p[gl.FRAGMENT_SHADER]) || "") + gl.getProgramInfoLog(p));
    prog[k].u = {}; for (const n of NAMES) prog[k].u[n] = gl.getUniformLocation(p, n);
  }
}

/* ------------------------------------------------------------------ unpack the city */
async function load() {
  const r = await fetch("city.bin");
  if (!r.ok) throw new Error("city " + r.status);
  return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
function build(b) {
  let i = 0;
  const u = () => { let v = 0, s = 0, c; do { c = b[i++]; v |= (c & 127) << s; s += 7; } while (c & 128); return v >>> 0; };
  const z = () => { const v = u(); return v & 1 ? -(v + 1) / 2 : v / 2; };
  const pen = () => { let x = 0, y = 0; return () => { x += z(); y += z(); return [x / 4, y / 4]; }; };

  /* hills */
  const nx = u(), ny = u(), step = u(), base = u(), VZ = 1.5, hs = new Float32Array(nx * ny);
  for (let k = 0, h = 0; k < hs.length; k++) { h += z(); hs[k] = h / 4 * VZ; }
  const X0 = -(nx - 1) * step / 2, Y0 = -(ny - 1) * step / 2;
  const H = (x, y) => {
    const a = clamp((x - X0) / step, 0, nx - 1.001), c = clamp((y - Y0) / step, 0, ny - 1.001), p = a | 0, q = c | 0, f = a - p, g = c - q, k = q * nx + p;
    return f + g < 1 ? hs[k] + (hs[k + 1] - hs[k]) * f + (hs[k + nx] - hs[k]) * g : hs[k + nx + 1] + (hs[k + nx] - hs[k + nx + 1]) * (1 - f) + (hs[k + 1] - hs[k + nx + 1]) * (1 - g);
  };
  const gp = [], gi = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const ex = x === 0 || x === nx - 1, ey = y === 0 || y === ny - 1, px = X0 + x * step, py = Y0 + y * step, e = step;
    const n = norm([H(px - e, py) - H(px + e, py), H(px, py - e) - H(px, py + e), 2 * e]);
    gp.push(ex ? px * 5 : px, ey ? py * 4 : py, hs[y * nx + x], n[0], n[1], n[2]);
    if (x < nx - 1 && y < ny - 1) { const k = y * nx + x; gi.push(k, k + 1, k + nx, k + 1, k + nx + 1, k + nx); }
  }

  /* route */
  let nextP = pen(); const R = [], S = [0];
  for (let k = u(); k--;) R.push(nextP());
  for (let k = 1; k < R.length; k++) S.push(S[k - 1] + Math.hypot(R[k][0] - R[k - 1][0], R[k][1] - R[k - 1][1]));
  const total = S[S.length - 1], el = [];
  for (let k = u(), h = 0; k--;) { h += z(); el.push(base + h / 4); }
  const raw = (s) => {
    if (s < 0) { const d = [R[2][0] - R[0][0], R[2][1] - R[0][1]], l = Math.hypot(...d); return [R[0][0] + d[0] / l * s, R[0][1] + d[1] / l * s]; }
    s = Math.min(s, total); let a = 0, c = S.length - 1;
    while (c - a > 1) { const m = (a + c) >> 1; S[m] > s ? c = m : a = m; }
    const t = (s - S[a]) / (S[c] - S[a] || 1); return [mix(R[a][0], R[c][0], t), mix(R[a][1], R[c][1], t)];
  };
  // soften the corners, so the bike and camera lean into them
  const fine = [], FS = 2;
  for (let s = -20; s <= total + 2; s += FS) { let x = 0, y = 0; for (let k = -3; k <= 3; k++) { const q = raw(s + k * 1.6); x += q[0]; y += q[1]; } fine.push([x / 7, y / 7]); }
  const at = (s) => { const f = clamp((s + 20) / FS, 0, fine.length - 1.001), k = f | 0, t = f - k; return [mix(fine[k][0], fine[k + 1][0], t), mix(fine[k][1], fine[k + 1][1], t)]; };

  /* ribbons: roads, the route and painted words all lie on the hills */
  const ribbon = (pts, w, lift, out, idx, s0 = 0, maxSeg = 14, zf = null) => {
    const P = [pts[0]]; for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], c = pts[k], n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / maxSeg)); for (let j = 1; j <= n; j++) P.push([mix(a[0], c[0], j / n), mix(a[1], c[1], j / n)]); }
    let s = s0, o = out.length / 6;
    for (let k = 0; k < P.length; k++) {
      const a = P[Math.max(0, k - 1)], c = P[Math.min(P.length - 1, k + 1)], p = P[k], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, tx = (c[0] - a[0]) / l, ty = (c[1] - a[1]) / l;
      if (k) s += Math.hypot(p[0] - P[k - 1][0], p[1] - P[k - 1][1]);
      let m = 1; if (k && k < P.length - 1) { const v = P[k - 1], q = [p[0] - v[0], p[1] - v[1]], ql = Math.hypot(...q) || 1; m = Math.min(1.6, 1 / Math.max(.5, (q[0] * tx + q[1] * ty) / ql)); }
      for (const e of [-1, 1]) { const x = p[0] - ty * w * e * -m, y = p[1] + tx * w * e * -m; out.push(x, y, (zf ? zf(x, y) : H(x, y)) + lift, w * e, s, w); }
      if (k) { const q = o + k * 2; idx.push(q - 2, q - 1, q, q, q - 1, q + 1); }
    }
  };

  /* buildings */
  const bp = [], bi = [], cells = []; nextP = pen();
  const quad = (a, c, zb, zt, r, hgt) => {
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, n = [(c[1] - a[1]) / l, -(c[0] - a[0]) / l, 0, r], o = bp.length / 10;
    bp.push(a[0], a[1], zb, ...n, 0, 0, hgt, c[0], c[1], zb, ...n, l, 0, hgt, c[0], c[1], zt, ...n, l, zt - zb, hgt, a[0], a[1], zt, ...n, 0, zt - zb, hgt);
    bi.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const count = u(); let cell = null;
  for (let k = 0; k < count; k++) {
    const n = u(), lv = u(), P = []; for (let j = 0; j < n; j++) P.push(nextP());
    let lo = 1e9, cx = 0, cy = 0; for (const p of P) { lo = Math.min(lo, H(p[0], p[1])); cx += p[0] / n; cy += p[1] / n; }
    const key = Math.floor(cx / 200) + "," + Math.floor(cy / 200), hgt = lv * 3.2 + .7, r = rnd() * .999, zt = lo + hgt;
    if (!cell || cell.key !== key) cells.push(cell = { key, x: 0, y: 0, n: 0, from: bi.length, r: 170, top: 0 });
    cell.x += cx; cell.y += cy; cell.n++; cell.top = Math.max(cell.top, zt);
    for (let j = 0; j < n; j++) quad(P[j], P[(j + 1) % n], lo - 1.5, zt, r, hgt + 1.5);
    const o = bp.length / 10; for (const p of P) bp.push(p[0], p[1], zt, 0, 0, 1, r, p[0], p[1], 0);
    for (const t of ears(P)) bi.push(o + t);
    cell.to = bi.length;
  }
  for (const c of cells) { c.x /= c.n; c.y /= c.n; }

  /* roads, with the Nairobi Expressway up on its pillars */
  const roads = []; nextP = pen();
  for (let k = u(); k--;) { const w = u() / 10, up = u(), P = []; for (let n = u(); n--;) P.push(nextP()); roads.push([w, up, P]); }
  roads.sort((a, c) => a[0] - c[0]);
  const rp = [], ri = [], from = bi.length, UP = 12;
  const deck = (x, y) => { let t = 0; for (let a = 0; a < 6; a++) t += H(x + Math.cos(a) * 90, y + Math.sin(a) * 90); return Math.max(t / 6, H(x, y)) + UP; };
  for (const [w, up, P] of roads) {
    if (!up) { ribbon(P, w, .22, rp, ri); continue; }
    const tmp = [], ti = []; ribbon(P, w, 0, tmp, ti, 0, 14, deck);
    for (let k = 0; k + 18 <= tmp.length; k += 12) {
      const v = (j) => [tmp[k + j * 6], tmp[k + j * 6 + 1], tmp[k + j * 6 + 2]], [a, c, d, e] = [v(0), v(1), v(2), v(3)], put = (p, dz, n) => bp.push(p[0], p[1], p[2] + dz, ...n, .3, 0, 0, 0);
      if (!e.every(Number.isFinite)) break;
      const l = norm(sub(a, c)), m = l.map((q) => -q);
      for (const [p, q, za, zb, n] of [[a, d, -1.7, 1, l], [c, e, -1.7, 1, m], [a, d, -1.7, 1, m], [c, e, -1.7, 1, l]]) { const t = bp.length / 10; put(p, za, n); put(q, za, n); put(q, zb, n); put(p, zb, n); bi.push(t, t + 1, t + 2, t, t + 2, t + 3); }
      const t = bp.length / 10; for (const [p, dz, n] of [[a, 0, [0, 0, 1]], [c, 0, [0, 0, 1]], [d, 0, [0, 0, 1]], [e, 0, [0, 0, 1]], [a, -1.7, [0, 0, -1]], [c, -1.7, [0, 0, -1]], [d, -1.7, [0, 0, -1]], [e, -1.7, [0, 0, -1]]]) put(p, dz, n);
      bi.push(t, t + 1, t + 2, t + 2, t + 1, t + 3, t + 4, t + 6, t + 5, t + 6, t + 7, t + 5);
      if (k % 36 === 0) { const x = (a[0] + c[0]) / 2, y = (a[1] + c[1]) / 2, s = 1.3, g = H(x, y) - 1, q = [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]]; if (!tooClose(x, y)) for (let j = 0; j < 4; j++) quad(q[j], q[(j + 1) % 4], g, a[2] - 1.5, .3, 0); }
    }
  }
  function tooClose(x, y) { for (let k = 0; k < fine.length; k += 2) if (Math.hypot(fine[k][0] - x, fine[k][1] - y) < 7) return true; return false; }
  if (bi.length > from) cells.push({ x: 0, y: 1500, r: 4000, from, to: bi.length, top: 60 });

  const tp = [], ti = [], LINE = 1.45; ribbon(fine.slice(10), LINE, .42, tp, ti, 0, 4);

  /* painted words */
  const C = document.createElement("canvas"), g = C.getContext("2d"); C.width = C.height = 1024;
  g.font = "800 100px Overpass, 'Arial Narrow', sans-serif"; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
  const pp = [], pi = []; let row = 0;
  const ROW = 1024 / 18;
  for (const [s, lines] of PAINT) lines.forEach((word, n) => {
    const y = row++ * ROW;
    g.save(); g.translate(512, y + ROW - 5); const tw = g.measureText(word).width, sx = Math.min(1000 / tw, 4.2); g.scale(sx, .62); g.fillText(word, 0, 0); g.restore();
    const wide = 3.6, long = 8.5, start = s + (lines.length - 1 - n) * 11, N = 6, o = pp.length / 6;
    for (let k = 0; k <= N; k++) { const d = start + long * k / N, p = at(d), q = at(d + 1), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, tx = (q[0] - p[0]) / l, ty = (q[1] - p[1]) / l, v = (y + ROW - ROW * k / N) / 1024;
      for (const e of [-1, 1]) { const x = p[0] + ty * wide * e, yy = p[1] - tx * wide * e; pp.push(x, yy, H(x, yy) + .55, .5 + e * .49, clamp(v, (y + .5) / 1024, (y + ROW - .5) / 1024), 0); }
      if (k) { const m = o + k * 2; pi.push(m - 2, m - 1, m, m, m - 1, m + 1); } }
  });

  /* trees */
  const tr = [], tc = []; nextP = pen(); cell = null;
  const nt = u();
  for (let k = 0; k < nt; k++) {
    const p = nextP(), key = Math.floor(p[0] / 200) + "," + Math.floor(p[1] / 200), c = rnd();
    if (!cell || cell.key !== key) tc.push(cell = { key, x: 0, y: 0, from: k, n: 0, r: 160, top: 60 });
    cell.x += p[0]; cell.y += p[1]; cell.n++;
    tr.push(p[0], p[1], H(p[0], p[1]) - .2, .8 + rnd() * .75, rnd(), c < .3 ? 1 : 0);
  }
  for (const c of tc) { c.x /= c.n; c.y /= c.n; }
  return { H, at, total, el, gp, gi, rp, ri, tp, ti, pp, pi, bp, bi, cells, tr, tc, C, count, nt, nr: roads.length };
}
// ear clipping, for the roofs
function ears(P) {
  const n = P.length, V = [...P.keys()], out = []; let guard = n * n;
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (V.length > 3 && guard--) {
    let cut = false;
    for (let i = 0; i < V.length; i++) {
      const ia = V[(i + V.length - 1) % V.length], ib = V[i], ic = V[(i + 1) % V.length], a = P[ia], b = P[ib], c = P[ic];
      if (area(a, b, c) <= 0) continue;
      let ok = true;
      for (const k of V) if (k !== ia && k !== ib && k !== ic && area(a, b, P[k]) >= 0 && area(b, c, P[k]) >= 0 && area(c, a, P[k]) >= 0) { ok = false; break; }
      if (ok) { out.push(ia, ib, ic); V.splice(i, 1); cut = true; break; }
    }
    if (!cut) V.splice(0, 1);
  }
  if (V.length === 3) out.push(...V);
  return out;
}

/* ------------------------------------------------------------------ meshes */
const meshes = [];
function wires() {
  for (const m of meshes) { const e = new Uint32Array(m.idx.length * 2); for (let k = 0, o = 0; k < m.idx.length; k += 3) { const [a, b, c] = [m.idx[k], m.idx[k + 1], m.idx[k + 2]]; e.set([a, b, b, c, c, a], o); o += 6; }
    gl.bindVertexArray(m.v); m.solid = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING); m.lines = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.lines); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, e, gl.STATIC_DRAW); m.idx = null; }
  gl.bindVertexArray(null);
}
function setWire(on) {
  if (on && meshes[0].idx) wires(); wire = on;
  for (const m of meshes) if (m.lines) { gl.bindVertexArray(m.v); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, on ? m.lines : m.solid); }
  gl.bindVertexArray(null); lastP = -1;
}
function mesh(data, idx, layout) {
  const v = gl.createVertexArray(), stride = layout.reduce((a, b) => a + b, 0) * 4; gl.bindVertexArray(v);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  let o = 0; layout.forEach((n, k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, n, gl.FLOAT, false, stride, o); o += n * 4; });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null); const m = { v, n: idx.length, idx }; meshes.push(m); return m;
}
function lathe(prof, n) { // [radius, z] pairs turned round the z axis
  const p = [], ix = [];
  prof.forEach(([r, z], k) => { const a = prof[Math.max(0, k - 1)], b = prof[Math.min(prof.length - 1, k + 1)], nz = -(b[0] - a[0]), nr = b[1] - a[1], l = Math.hypot(nz, nr) || 1;
    for (let j = 0; j <= n; j++) { const t = j / n * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); p.push(r * c, r * s, z, nr / l * c, nr / l * s, nz / l); if (k && j < n) { const q = k * (n + 1) + j, w = n + 1; ix.push(q - w, q - w + 1, q, q, q - w + 1, q + 1); } } });
  return [p, ix];
}
function torus(R, r, n, m) {
  const p = [], ix = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = i / n * 2 * Math.PI, b = j / m * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), k = Math.cos(b), q = Math.sin(b);
    p.push((R + r * k) * c, r * q, (R + r * k) * s, k * c, q, k * s); if (i && j) { const e = i * (m + 1) + j, w = m + 1; ix.push(e - w - 1, e - w, e - 1, e - 1, e - w, e); } }
  return [p, ix];
}

/* ------------------------------------------------------------------ the rider */
function makeRider() {
  const tube = mesh(...lathe([[0, 0], [1, 0], [1, 1], [0, 1]], 8), [3, 3]), ball = mesh(...lathe([[0, -1], [.5, -.87], [.87, -.5], [1, 0], [.87, .5], [.5, .87], [0, 1]], 12), [3, 3]), wheel = mesh(...torus(.335, .028, 28, 6), [3, 3]);
  const INK = [.055, .065, .10, 0], ORANGE = [1, .30, .07, .10], WHITE = [.95, .95, .95, .05], SKIN = [.36, .22, .15, 0], GREY = [.30, .32, .36, 0];
  let base, draw;
  const bar = (a, b, r, c) => { const d = sub(b, a), l = Math.hypot(...d), w = norm(d), s = norm(cross(Math.abs(w[2]) > .95 ? [0, 1, 0] : [0, 0, 1], w)), t = cross(w, s); draw(tube, mul(base, new Float32Array([s[0] * r, s[1] * r, s[2] * r, 0, t[0] * r, t[1] * r, t[2] * r, 0, w[0] * l, w[1] * l, w[2] * l, 0, a[0], a[1], a[2], 1])), c); };
  const dotAt = (p, x, y, z, c) => draw(ball, mul(base, new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, p[0], p[1], p[2], 1])), c);
  return (world, dist, d, night) => {
    base = world; draw = d;
    const spin = dist / .335, crank = dist / 1.9, BB = [-.06, 0, .30], seat = [-.24, 0, .92], head = [.40, 0, .90], rear = [-.50, 0, .335], front = [.54, 0, .335], grip = [.50, 0, 1.0];
    for (const w of [rear, front]) {
      draw(wheel, mul(base, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, w[0], w[1], w[2], 1])), INK);
      for (let k = 0; k < 5; k++) { const a = -spin + k * Math.PI / 5, c = Math.cos(a) * .32, s = Math.sin(a) * .32; bar([w[0] - c, 0, w[2] - s], [w[0] + c, 0, w[2] + s], .006, GREY); }
    }
    for (const [a, b, r] of [[BB, seat, .026], [BB, head, .030], [[-.20, 0, .80], head, .026], [BB, rear, .018], [[-.20, 0, .80], rear, .016], [head, front, .022]]) bar(a, b, r, ORANGE);
    bar([-.36, 0, .95], [-.12, 0, .95], .05, INK); bar([.50, -.22, 1.0], [.50, .22, 1.0], .018, INK); bar(head, grip, .02, INK);
    const hip = [-.22, 0, 1.02], sh = [.18, 0, 1.45];
    bar(hip, sh, .145, ORANGE); dotAt(sh, .16, .20, .15, ORANGE); dotAt(hip, .16, .17, .15, INK);
    bar([.20, 0, 1.5], [.25, 0, 1.62], .055, SKIN); dotAt([.29, 0, 1.69], .105, .09, .12, SKIN); dotAt([.265, 0, 1.755], .155, .105, .095, WHITE);
    for (const s of [-1, 1]) {
      const a = -crank + (s > 0 ? Math.PI : 0), foot = [BB[0] + Math.cos(a) * .17, s * .10, BB[2] + Math.sin(a) * .17 + .04], h = [hip[0], s * .09, hip[2] - .03];
      const v = sub(foot, h), L = Math.min(.885, Math.hypot(v[0], v[2])), q = Math.sqrt(Math.max(0, .45 * .45 - L * L / 4)), m = [(foot[0] + h[0]) / 2, s * .10, (foot[2] + h[2]) / 2], k = [m[0] - v[2] / L * q, s * .11, m[2] + v[0] / L * q];
      bar(h, k, .072, INK); bar(k, foot, .046, SKIN); dotAt([foot[0] + .05, foot[1], foot[2] - .02], .12, .045, .04, WHITE); bar([BB[0], s * .06, BB[2]], [foot[0], s * .06, foot[2] - .04], .012, GREY);
      const e = [.33, s * .25, 1.20]; bar([sh[0], s * .17, sh[2]], e, .044, ORANGE); bar(e, [.50, s * .19, 1.02], .034, SKIN);
    }
    dotAt([-.36, 0, .84], .03, .03, .03, [1, .05, .03, .25 + night * 2.2]); dotAt([.56, 0, .98], .035, .035, .035, [1, .9, .7, night * 2.5]);
  };
}

/* ------------------------------------------------------------------ run */
let city, M, rider, W = 0, Hh = 0, dpr = 1, quality = 1, wire = false;
const SH = innerWidth < 700 ? 1024 : 2048;
let shadowTex, shadowFB;
const track = $("#ride"), beats = [...document.querySelectorAll("[data-from]")].map((el) => ({ el, a: +el.dataset.from, b: +el.dataset.to, on: null }));
const ui = { step: $("#step"), dist: $("#stepDist"), say: $("#stepSay"), icon: $("#stepIcon"), km: $("#km"), alt: $("#alt"), time: $("#clock"), dot: $("#profDot"), done: $("#profDone"), hud: $("#hud"), fast: $("#fast"), prof: $("#profile") };
const target = () => { const r = track.getBoundingClientRect(); return clamp(-r.top / (r.height - innerHeight)); };
let cur = 0, lastP = -1, lastStep = -1, began = 0, still = 0, finished = false;

function resize() {
  W = innerWidth; Hh = canvas.clientHeight || innerHeight; dpr = Math.min(devicePixelRatio || 1, W < 700 ? 1.75 : 1.6) * quality;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr); lastP = -1;
}
function hud(p, s) {
  const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  for (const b of beats) { const on = p >= b.a && p <= b.b; if (on !== b.on) { b.on = on; b.el.classList.toggle("on", on); b.el.inert = !on; } }
  root.classList.toggle("talk", beats.some((b) => b.on));
  root.dataset.sky = wire || p < .25 ? "night" : "day";
  ui.hud.classList.toggle("on", p > .055 && p < .985);
  ui.step.classList.toggle("on", p > .215 && p < .975);
  let k = STEPS.findIndex((q) => q[0] > s - 4); if (k < 0) k = STEPS.length - 1;
  const left = Math.max(0, STEPS[k][0] - s);
  text(ui.dist, k === STEPS.length - 1 && left < 12 ? "Now" : left < 20 ? "Now" : left < 1000 ? Math.round(left / 10) * 10 + " m" : (left / 1000).toFixed(1) + " km");
  if (k !== lastStep) { lastStep = k; text(ui.say, STEPS[k][2]); ui.icon.setAttribute("href", "#i-" + STEPS[k][1]); }
  text(ui.km, (s / 1000).toFixed(2));
  const e = city.el, f = clamp(s / 30, 0, e.length - 1.001), j = f | 0; text(ui.alt, Math.round(mix(e[j], e[j + 1], f - j)).toLocaleString("en"));
  const min = 7 * 60 + 42 + s / 300; text(ui.time, "0" + Math.floor(min / 60) + ":" + String(Math.floor(min % 60)).padStart(2, "0"));
  const x = clamp(s / city.total); ui.dot.style.transform = `translateX(${(x * ui.prof.clientWidth).toFixed(1)}px)`; ui.done.style.clipPath = `inset(0 ${(100 - x * 100).toFixed(2)}% 0 0)`;
  ui.prof.setAttribute("aria-valuenow", Math.round(s));
  if (p > .02 && !began) began = performance.now(); if (p < .01) { began = 0; finished = false; }
  if (p > .95 && began && !finished) { finished = true; const sec = Math.max(1, (performance.now() - began) / 1000), kmh = Math.round(4.964 / sec * 3600);
    ui.fast.textContent = `You scrolled 5 km in ${sec < 90 ? Math.round(sec) + (sec < 1.5 ? " second" : " seconds") : Math.round(sec / 60) + " minutes"}. That's ${kmh.toLocaleString("en")} km/h. On a bike, allow 18 minutes.`; }
}

function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden || track.getBoundingClientRect().bottom < 0) return;
  const to = target(), gap = to - cur; cur = Math.abs(gap) < .00004 ? to : cur + gap * (1 - Math.exp(-Math.min(64, now - (frame.t || now)) / 130));
  const dt = now - (frame.t || now); frame.t = now;
  if (cur === lastP) { still += dt; if (still > 400 && (frame.n = (frame.n || 0) + 1) % 3) return; } else still = 0; // resting: a third of the frames, to save battery
  // if the phone can't keep up, lower the sharpness before the smoothness
  if (dt > 0 && dt < 250 && still === 0) { frame.avg = mix(frame.avg || 16, dt, .05); if (frame.avg > 30 && quality > .55 && now - (frame.q || 0) > 1500) { frame.q = now; quality *= .85; resize(); frame.avg = 20; } }
  lastP = cur; render(cur, now / 1000);
}

function render(p, t) {
  const [, s, back, up, side, ahead, lift, fov, day] = shot(p), L = light(wire ? 0 : day), { at, H } = city, tall = W < Hh;
  hud(p, s);
  const me = at(s), nose = at(s + 2), tail = at(s - 2), hd = norm([nose[0] - tail[0], nose[1] - tail[1], 0]), z = H(me[0], me[1]) + .45;
  // the camera rides the same road, a little behind
  const high = smooth(clamp((up - 60) / 300)), bx = at(s - Math.min(back, 60)), b2 = at(s - Math.min(back, 60) + 4), bd = norm([b2[0] - bx[0], b2[1] - bx[1], 0]);
  const cx = [-40, 60], k = tall ? 2.05 : 1.2; // from above, frame the whole trip
  const close = tall ? .45 : 1; let eye = [bx[0] + bd[1] * side * close, bx[1] - bd[0] * side * close, 0]; eye[2] = Math.max(H(eye[0], eye[1]), z - 2) + up * (tall ? 1.12 : 1);
  const la = at(Math.min(s + ahead, city.total)); let aim = [la[0], la[1], mix(z, H(la[0], la[1]), .6) + lift];
  if (high > 0) { const e = p > .5 ? [cx[0] + 150, -900 * k, 2350 * k] : [cx[0] - 500, -2350 * k, 1750 * k], a = p > .5 ? [cx[0], 60, 0] : [cx[0], -150, 0]; const w = smooth(high); eye = eye.map((v, i) => mix(v, e[i], w)); aim = aim.map((v, i) => mix(v, a[i], w)); }
  // never lose the rider round a bend
  if (high < 1) { const ya = Math.atan2(aim[1] - eye[1], aim[0] - eye[0]), yb = Math.atan2(me[1] - eye[1], me[0] - eye[0]), lim = tall ? .10 : .19; let dy = ya - yb; dy -= Math.round(dy / 2 / Math.PI) * 2 * Math.PI;
    const fix = (clamp(dy, -lim, lim) - dy) * (1 - high), cc = Math.cos(fix), sc = Math.sin(fix), ax = aim[0] - eye[0], ay = aim[1] - eye[1]; aim = [eye[0] + ax * cc - ay * sc, eye[1] + ax * sc + ay * cc, aim[2]]; }
  const turn = at(s + 14), lean = clamp(((turn[0] - me[0]) * -hd[1] + (turn[1] - me[1]) * hd[0]) / 14, -.5, .5);
  const asp = W / Hh, fv = tall ? fov * 1.12 : fov * .86, near = high > .2 ? 20 : .6;
  const V = look(eye, aim, norm([-hd[1] * lean * -.10 * (1 - high), hd[0] * lean * -.10 * (1 - high), 1])), PR = persp(fv, asp, near, 12000); PR[8] = tall ? 0 : mix(-.24, -.30, high); PR[9] = tall ? mix(mix(-.06, -.03, clamp(p / .06)), p > .5 ? .22 : .30, high) : mix(mix(.04, -.10, clamp(p / .06)), -.04, high); // leave room for the words
  const VP = mul(PR, V);
  // sunlight's view, for shadows
  const reach = mix(150, 2300, high), c = high > .5 ? [0, 0, 60] : [me[0] + hd[0] * reach * .62, me[1] + hd[1] * reach * .62, z], sp = norm(L.dir), le = [c[0] + sp[0] * 2400, c[1] + sp[1] * 2400, c[2] + sp[2] * 2400];
  const SVP = mul(ortho(reach, 100, 5200), look(le, c));

  const set = (k) => {
    const { p: g, u } = prog[k]; gl.useProgram(g);
    gl.uniformMatrix4fv(u.uVP, false, pass ? SVP : VP); gl.uniformMatrix4fv(u.uSVP, false, SVP); gl.uniform3fv(u.uEye, eye); gl.uniform3fv(u.uTop, L.top); gl.uniform3fv(u.uHor, L.hor); gl.uniform3fv(u.uSun, L.sun); gl.uniform3fv(u.uAmb, L.amb); gl.uniform3fv(u.uGnd, L.gnd); gl.uniform3fv(u.uDir, sp);
    gl.uniform4f(u.uFog, mix(1 / 820, tall ? 1 / 13000 : 1 / 7800, Math.sqrt(high)), high, 0, 0); gl.uniform1f(u.uWin, L.win); gl.uniform1f(u.uT, t % 1000); gl.uniform1f(u.uAt, s); gl.uniform4f(u.uBike, me[0], me[1], z, 1); gl.uniform2f(u.uHead, hd[0], hd[1]); gl.uniform1i(u.uShadow, 0); return u;
  };
  const far = high > .05 ? 1e5 : 1500, side4 = planes(VP);
  const seen = (q) => pass ? Math.hypot(q.x - c[0], q.y - c[1]) < reach * 1.5 + q.r : Math.hypot(q.x - eye[0], q.y - eye[1]) < far && side4.every((n) => n[0] * q.x + n[1] * q.y + n[2] * 30 + n[3] > -q.r);
  const E = gl.UNSIGNED_INT, mode = wire ? gl.LINES : gl.TRIANGLES, X = wire ? 2 : 1;
  const marks = () => {
    const u = set("solid"), put = (m, q, r, h, col) => { const g = H(q[0], q[1]); gl.uniformMatrix4fv(u.uM, false, new Float32Array([r, 0, 0, 0, 0, r, 0, 0, 0, 0, h, 0, q[0], q[1], g, 1])); gl.uniform4fv(u.uC, col); gl.bindVertexArray(m.v); gl.drawElements(mode, m.n * X, E, 0); };
    const big = mix(1, tall ? 2.3 : 1.5, high), end = at(city.total), go = at(0), glow = L.win * 1.4;
    put(M.pole, end, .16 * big * (high > .3 ? 22 : 1), 15 * (high > .3 ? big * 9 : 1), [.055, .065, .10, 0]);
    const g = H(end[0], end[1]), up2 = high > .3 ? big * 135 : 15, r = high > .3 ? big * 34 : 2.1;
    gl.uniformMatrix4fv(u.uM, false, new Float32Array([r, 0, 0, 0, 0, r, 0, 0, 0, 0, r, 0, end[0], end[1], g + up2, 1])); gl.uniform4fv(u.uC, [1, .30, .07, .25 + glow]); gl.bindVertexArray(M.ball.v); gl.drawElements(mode, M.ball.n * X, E, 0);
    if (high > .3) put(M.ball, go, 36 * big, 36 * big, [.97, .97, .97, .1 + glow * .7]);
  };
  const solids = () => {
    set(pass ? "blockD" : "block"); gl.bindVertexArray(M.block.v);
    let from = -1, to = -1; // neighbouring blocks go out in one call
    for (const q of city.cells) { if (!seen(q)) continue; if (q.from !== to) { if (to > from) gl.drawElements(mode, (to - from) * X, E, from * 4 * X); from = q.from; } to = q.to; }
    if (to > from) gl.drawElements(mode, (to - from) * X, E, from * 4 * X);
    if (high < .9 || !pass) { set(pass ? "treeD" : "tree"); gl.bindVertexArray(M.tree.v); gl.bindBuffer(gl.ARRAY_BUFFER, M.inst);
      for (const q of city.tc) if (seen(q)) { gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 24, q.from * 24); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 24, q.from * 24 + 16); gl.drawElementsInstanced(mode, M.tree.n * X, E, 0, q.n); } }
    if (high < .6) { const u = set(pass ? "solidD" : "solid"), f = 1.18, r = -lean * .55, up3 = [-hd[1] * Math.sin(r), hd[0] * Math.sin(r), Math.cos(r)], sl = cross(up3, hd), ahead2 = at(s + 1), pitch = H(ahead2[0], ahead2[1]) + .45 - z, fw = norm([hd[0], hd[1], pitch]);
      const world = new Float32Array([fw[0] * f, fw[1] * f, fw[2] * f, 0, sl[0] * f, sl[1] * f, sl[2] * f, 0, up3[0] * f, up3[1] * f, up3[2] * f, 0, me[0], me[1], z + .02, 1]);
      rider(world, s, (m, mat, col) => { gl.uniformMatrix4fv(u.uM, false, mat); if (!pass) gl.uniform4fv(u.uC, col); gl.bindVertexArray(m.v); gl.drawElements(mode, m.n * X, E, 0); }, L.win); }
  };
  let pass = 1;
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB); gl.viewport(0, 0, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 3); solids();
  pass = 0; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.DEPTH_BUFFER_BIT); gl.polygonOffset(0, 0); gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.depthMask(false); gl.disable(gl.DEPTH_TEST); { const u = set("sky"); gl.uniformMatrix4fv(u.uInv, false, invert(VP)); gl.bindVertexArray(M.none); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  const draw = (k, m) => { const u = set(k); gl.bindVertexArray(m.v); if (u.uDraw) gl.uniform1f(u.uDraw, p < .05 ? 4964 : p < .06 ? 4964 : p < .19 ? mix(s + 40, 4964, smooth(clamp((p - .09) / .07))) : 4964); if (u.uTex) { gl.uniform1i(u.uTex, 1); } gl.drawElements(mode, m.n * X, E, 0); };
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); draw("ground", M.ground);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  gl.polygonOffset(-1, -2); draw("road", M.road); gl.polygonOffset(-2, -4); draw("route", high > .3 ? M.routeFar : M.route); if (high < .3) { gl.polygonOffset(-3, -6); draw("paint", M.paint); }
  gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true); gl.disable(gl.BLEND); solids();
  marks();
  gl.bindVertexArray(null);
}
function planes(m) { const o = []; for (const [a, s] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { const n = [0, 1, 2, 3].map((k) => m[k * 4 + 3] + s * m[k * 4 + a]), l = Math.hypot(n[0], n[1], n[2]); o.push(n.map((v) => v / l)); } return o; }
function invert(m) {
  const o = new Float32Array(16), a = [...m], b = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let c = 0; c < 4; c++) { let r = c; for (let k = c + 1; k < 4; k++) if (Math.abs(a[c * 4 + k]) > Math.abs(a[c * 4 + r])) r = k;
    for (let k = 0; k < 4; k++) { [a[k * 4 + c], a[k * 4 + r]] = [a[k * 4 + r], a[k * 4 + c]]; [b[k * 4 + c], b[k * 4 + r]] = [b[k * 4 + r], b[k * 4 + c]]; }
    const d = a[c * 4 + c]; for (let k = 0; k < 4; k++) { a[k * 4 + c] /= d; b[k * 4 + c] /= d; }
    for (let q = 0; q < 4; q++) if (q !== c) { const f = a[c * 4 + q]; for (let k = 0; k < 4; k++) { a[k * 4 + q] -= f * a[k * 4 + c]; b[k * 4 + q] -= f * b[k * 4 + c]; } } }
  o.set(b); return o;
}

/* ------------------------------------------------------------------ start */
async function start() {
  const bytes = await load();
  try { await document.fonts.load("800 40px Overpass"); } catch { /* the words fall back to another font */ }
  city = build(bytes); ready();
  const wide = city.tp.slice(); for (let k = 0; k < wide.length; k += 12) { const x = (wide[k] + wide[k + 6]) / 2, y = (wide[k + 1] + wide[k + 7]) / 2, f = (innerWidth < 700 ? 25 : 16) / 1.45; for (const o of [0, 6]) { wide[k + o] = x + (wide[k + o] - x) * f; wide[k + o + 1] = y + (wide[k + o + 1] - y) * f; wide[k + o + 2] += 9; wide[k + o + 3] *= f; wide[k + o + 5] *= f; } }
  const ico = lathe([[.13, 0], [.11, 2.1], [.12, 2.3], [1.5, 2.5], [2.35, 3.3], [2.2, 4.3], [1.25, 5.2], [0, 5.45]], 7);
  for (let k = 0; k < ico[0].length; k += 6) if (ico[0][k + 2] > 2.4) { const j = .88 + .24 * Math.abs(Math.sin(k * 12.9)); if (k % 48 < 42) { ico[0][k] *= j; ico[0][k + 1] *= j; } }
  M = { ground: mesh(city.gp, city.gi, [3, 3]), road: mesh(city.rp, city.ri, [3, 3]), route: mesh(city.tp, city.ti, [3, 3]), routeFar: mesh(wide, city.ti, [3, 3]), paint: mesh(city.pp, city.pi, [3, 3]), block: mesh(city.bp, city.bi, [3, 4, 3]), tree: mesh(...ico, [3, 3]), none: gl.createVertexArray(), pole: mesh(...lathe([[0, 0], [1, 0], [1, 1], [0, 1]], 10), [3, 3]), ball: mesh(...lathe([...Array(13)].map((_, k) => [Math.sin(k / 12 * Math.PI), -Math.cos(k / 12 * Math.PI)]), 20), [3, 3]) };
  gl.bindVertexArray(M.tree.v); M.inst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, M.inst); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(city.tr), gl.STATIC_DRAW);
  for (const k of [2, 3]) { gl.enableVertexAttribArray(k); gl.vertexAttribDivisor(k, 1); } gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 24, 16); gl.bindVertexArray(null);
  rider = makeRider();
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, city.C); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const an = gl.getExtension("EXT_texture_filter_anisotropic"); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  gl.activeTexture(gl.TEXTURE0); shadowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SH, SH);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  shadowFB = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // the hill profile doubles as the scroll bar
  const e = city.el, lo = Math.min(...e), hi = Math.max(...e), line = e.map((v, k) => `${(k / (e.length - 1) * 1000).toFixed(1)} ${(34 - (v - lo) / (hi - lo) * 28).toFixed(1)}`).join("L");
  for (const q of document.querySelectorAll(".prof-line")) q.setAttribute("d", "M" + line);
  document.querySelector(".prof-fill").setAttribute("d", "M0 40L" + line + "L1000 40Z");

  root.classList.add("live"); resize(); cur = target(); addEventListener("resize", resize);
  canvas.addEventListener("webglcontextlost", () => root.classList.remove("live"));
  requestAnimationFrame(frame);
  window.pedaline = { city, go: (p) => { cur = p; scrollTo({ top: track.offsetTop + p * (track.offsetHeight - innerHeight), behavior: "instant" }); render(p, 1); } };
  console.log(`%cPedaline%c  ${city.count.toLocaleString("en")} real buildings, ${(bytes.length / 1024).toFixed(0)} KB of Nairobi unpacked, no libraries.\nPress W for the wireframe. pedaline.go(0.8) takes you under the Expressway.`, "font:800 22px Overpass,sans-serif;color:#FF5A1F", "font:14px Overpass,sans-serif");
  controls();
  if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

function controls() {
  const top = (p) => track.offsetTop + p * (track.offsetHeight - innerHeight);
  /* autopilot: slide to start, like the app */
  const slide = $("#slide"), knob = $("#knob"); let auto = 0, x0 = null, dx = 0, moved = false;
  const stop = () => { if (auto) cancelAnimationFrame(auto); auto = 0; };
  const go = () => { stop(); const from = scrollY, to = top(.965), t0 = performance.now(), T = 46000 * (to - from) / to; const run = (t) => { const k = clamp((t - t0) / T); scrollTo({ top: mix(from, to, k < .04 ? k * k * 12.5 : k < .96 ? (k - .02) / .96 : 1 - (1 - k) * (1 - k) * 13.0), behavior: "instant" }); if (k < 1) auto = requestAnimationFrame(run); else auto = 0; }; auto = requestAnimationFrame(run); };
  const room = () => slide.clientWidth - knob.offsetWidth - 12, put = (v, ease) => { knob.style.transition = ease ? "transform .25s cubic-bezier(.2,.8,.2,1)" : "none"; knob.style.transform = `translateX(${v}px)`; };
  slide.addEventListener("pointerdown", (e) => { x0 = e.clientX; dx = 0; moved = false; slide.setPointerCapture(e.pointerId); });
  slide.addEventListener("pointermove", (e) => { if (x0 === null) return; dx = clamp(e.clientX - x0, 0, room()); if (dx > 6) moved = true; put(dx); });
  const end = () => { if (x0 === null) return; x0 = null; setTimeout(() => { moved = false; }, 0); if (moved) { if (dx > room() * .6) { put(room(), true); go(); setTimeout(() => put(0, true), 1200); } else put(0, true); } };
  slide.addEventListener("pointerup", end); slide.addEventListener("pointercancel", end);
  slide.addEventListener("click", (e) => { if (moved) { e.preventDefault(); return; } put(room(), true); go(); setTimeout(() => put(0, true), 1200); });
  for (const ev of ["wheel", "touchstart"]) addEventListener(ev, (e) => { if (!slide.contains(e.target)) stop(); }, { passive: true });
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === "w" || e.key === "W")) { setWire(!wire); return; }
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " ", "Escape", "Tab"].includes(e.key) && e.target !== slide) stop();
  });
  /* drag along the hill profile */
  const at = (x) => { const r = ui.prof.getBoundingClientRect(), s = clamp((x - r.left) / r.width) * city.total; let a = 0, b = 1; for (let k = 0; k < 24; k++) { const m = (a + b) / 2; shot(m)[1] < s ? a = m : b = m; } stop(); scrollTo({ top: top(a), behavior: "instant" }); };
  let held = false;
  ui.prof.addEventListener("pointerdown", (e) => { held = true; ui.prof.setPointerCapture(e.pointerId); at(e.clientX); });
  ui.prof.addEventListener("pointermove", (e) => held && at(e.clientX));
  for (const ev of ["pointerup", "pointercancel"]) ui.prof.addEventListener(ev, () => { held = false; });
  ui.prof.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); stop(); scrollBy({ top: d * track.offsetHeight * .02, behavior: "instant" }); } });
}
start().catch((e) => { root.classList.remove("live"); console.warn("Pedaline: showing the still version.", e); });
})();
