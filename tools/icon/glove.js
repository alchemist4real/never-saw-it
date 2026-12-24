// The glove, as a signed distance field under one hard overhead lamp. No model file, no stock art.
// render(size, opts) -> canvas. opts.view: 'full' | 'mono'
const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 R; uniform vec2 C; uniform float Z; uniform float DOT; uniform int MODE; uniform vec2 G; uniform float FADE; uniform float SS;
#define PI 3.14159265
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
float ell(vec3 p,vec3 r){float a=length(p/r),b=length(p/(r*r));return a*(a-1.)/b;}
float cap(vec3 p,vec3 a,vec3 b,float ra,float rb){vec3 q=p-a,d=b-a;float h=clamp(dot(q,d)/dot(d,d),0.,1.);return length(q-d*h)-mix(ra,rb,h);}
// x: elbow(-) to knuckles(+), y: back of the hand up, z: thumb side
float mitt(vec3 p){
  float d=ell(p-vec3(.20,.10,-.02),vec3(.66,.47,.46));            // padded back of the hand
  d=smin(d,ell(p-vec3(.56,.02,-.02),vec3(.36,.47,.46)),.16);      // knuckles
  d=smin(d,ell(p-vec3(.34,-.24,-.02),vec3(.44,.27,.40)),.20);     // curled fingers
  d=smin(d,cap(p,vec3(-.62,-.04,0.),vec3(-.15,0.,0.),.29,.38),.16); // wrist
  // the crease where the fingers fold into the palm
  float c=length(vec2(p.y+.16+.10*(p.x-.4),max(abs(p.z)-.9,0.)))-.0;
  d+=.022*exp(-c*c*900.)*smoothstep(-.05,.35,p.x)*smoothstep(.86,.62,p.x);
  return d;
}
float thumb(vec3 p){
  float d=cap(p,vec3(-.26,-.12,.30),vec3(.16,-.02,.47),.185,.175);
  return smin(d,cap(p,vec3(.16,-.02,.47),vec3(.44,-.05,.40),.175,.14),.05);
}
float cuff(vec3 p){
  float x=p.x+.98; float r=.335+.05*smoothstep(.3,-.4,x);
  float d=length(p.yz-vec2(-.05,0.))-r;
  d=smax(d,abs(x)-.38,.05);
  d-=.010*smoothstep(.02,.0,abs(abs(x)-.30));                      // piping
  return d;
}
// tape wrapped round the wrist
float tape(vec3 p){float x=p.x+.60;float d=length(p.yz-vec2(-.045,0.))-(.335-.004*cos(x*110.));return smax(d,abs(x)-.085,.02);}
vec2 U(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 p){
  float m=mitt(p),t=thumb(p);
  vec2 r=vec2(m,1.); r=U(r,vec2(t,2.));
  r.x=min(r.x,smin(m,t,.035));
  r=U(r,vec2(cuff(p),3.)); r=U(r,vec2(tape(p),4.));
  return r;
}
vec3 nrm(vec3 p){vec2 e=vec2(.0012,-.0012);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
mat3 M;
void setup(){
  float ya=YAW,pi_=PITCH,ro=ROLL;
  mat3 a=mat3(cos(ya),0,-sin(ya),0,1,0,sin(ya),0,cos(ya));
  mat3 b=mat3(1,0,0,0,cos(pi_),sin(pi_),0,-sin(pi_),cos(pi_));
  mat3 c=mat3(cos(ro),sin(ro),0,-sin(ro),cos(ro),0,0,0,1);
  M=c*b*a;
}
vec3 inv(vec3 v){return transpose(M)*v;}
const float CAM=3.6;
bool march(vec2 uv,out vec3 pos,out float tt,out float near){
  vec3 ro=vec3(0,0,CAM),rd=normalize(vec3(uv,-FOC));
  float t=1.4; near=9.;
  for(int i=0;i<140;i++){vec3 p=inv(ro+rd*t);float d=map(p).x;near=min(near,d);if(d<.0008){pos=ro+rd*t;tt=t;return true;}t+=d*.8;if(t>7.)break;}
  return false;
}
float shadow(vec3 p,vec3 l){float r=1.,t=.03;for(int i=0;i<48;i++){float d=map(inv(p+l*t)).x;r=min(r,9.*d/t);t+=clamp(d,.012,.12);if(r<.002||t>3.)break;}return clamp(r,0.,1.);}
float ao(vec3 p,vec3 n){float s=0.,w=1.;for(int i=1;i<6;i++){float h=.045*float(i);s+=(h-map(inv(p+n*h)).x)*w;w*=.7;}return clamp(1.-2.2*s,0.,1.);}
float hash(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float lum(vec2 uv,out float hit,out vec3 q){
  vec3 p;float t,nr;hit=0.;q=vec3(0);
  if(!march(uv,p,t,nr))return 0.;
  hit=1.;q=inv(p);
  vec2 mm=map(q);vec3 n=normalize(M*nrm(q));vec3 v=normalize(vec3(0,0,CAM)-p);
  // leather is never quite smooth
  vec2 g=q.xy*9.;float w=noise(g+q.z*7.)+.5*noise(g*2.3);n=normalize(n+.05*vec3(w-.75,noise(g+31.)-.5,0.));
  vec3 L=normalize(KEY);
  float sh=shadow(p+n*.004,L),a=ao(p,n);
  float dif=max(dot(n,L),0.)*sh;
  vec3 h=normalize(L+v);float sp=pow(max(dot(n,h),0.),38.)*sh;
  float rim=pow(1.-max(dot(n,v),0.),3.)*max(dot(n,normalize(vec3(-.2,.9,-.7))),0.);
  float alb=mm.y>3.5?.98:mm.y>2.5?.62:.86;
  float c=alb*(dif*1.12+.035*a)+sp*.35+rim*.35*sh;
  c*=mix(.45,1.,a);
  c*=smoothstep(FADE-.75,FADE+.35,q.x);            // the arm belongs to the dark
  return c;
}
float edge(vec2 uv){vec3 p;float t,n;return march(uv,p,t,n)?-1.:n;}
void main(){
  setup();
  vec3 acc=vec3(0);float al=0.;
  vec2 px=gl_FragCoord.xy;
  int N=int(SS);
  float hitA=0.,ghostA=0.,L=0.,crease=0.;
  for(int j=0;j<N;j++)for(int i=0;i<N;i++){
    vec2 s=px+(vec2(i,j)+.5)/SS-.5;
    vec2 uv=((s-.5*R)/R.y*2.-C)/Z;
    float h;vec3 q;float l=lum(uv,h,q);
    L+=l;hitA+=h;
    if(MODE==1&&h>.5){float d1=thumb(q),d2=mitt(q);
      crease+=max(smoothstep(.055,.04,abs(d1-d2)*step(-.3,q.x)+ (d1>.2?9.:0.)),smoothstep(.055,.045,abs(q.x+.50)));}
    // the phantom: the same glove, where he was sure it would be
    vec3 pp;float tt,nn;vec2 gv=uv-G/Z;
    bool gh=march(gv,pp,tt,nn);
    if(gh&&h<.5){float gx=inv(pp).x;ghostA+=smoothstep(FADE+.05,FADE+.55,gx);}
  }
  float n2=float(N*N);L/=n2;hitA/=n2;ghostA/=n2;crease/=n2;
  if(MODE==1){float m=clamp(hitA-crease,0.,1.);o=vec4(1.,1.,1.,1.)*m;return;}
  // print it: strong curve, then a 45 degree screen that only bites in the mid tones
  L=1.-exp(-1.9*L);L=smoothstep(.02,.94,L);
  if(DOT>0.){
    vec2 q=rot(PI/4.)*px/DOT*PI;float scr=.5+.25*(cos(q.x*2.)+cos(q.y*2.));
    float dotv=smoothstep(-.11,.11,L-scr*.92-.02);
    float k=smoothstep(.02,.16,L);
    L=mix(L,mix(dotv,L,.42),k);
  }
  vec3 paper=vec3(.929,.914,.882);
  vec3 col=paper*L;
  col+=vec3(1.,.169,.110)*ghostA*(1.-L);
  float aOut=max(max(col.r,col.g),col.b);
  o=vec4(col,aOut);                                  // premultiplied, exact over black
}`;
const VERT = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0,1);}`;

export function render(w, h, opts = {}) {
  const o = { x: 0, y: 0, zoom: 1, dot: 0, mono: false, ghost: [-0.17, 0.1], fade: -0.75, ss: 2,
    yaw: 0.95, pitch: 0.2, roll: 0.42, foc: 1.75, key: [-0.25, 0.85, 0.5], ...opts };
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const gl = c.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  const f = (n) => Number(n).toFixed(5);
  const src = FRAG.replaceAll('YAW', f(o.yaw)).replaceAll('PITCH', f(o.pitch)).replaceAll('ROLL', f(o.roll))
    .replaceAll('FOC', f(o.foc)).replaceAll('KEY', `vec3(${o.key.map(f)})`);
  const pr = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, src]]) {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(pr, sh);
  }
  gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(pr, 'p'), 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(pr, n);
  gl.uniform2f(u('R'), w, h); gl.uniform2f(u('C'), o.x, o.y); gl.uniform1f(u('Z'), o.zoom);
  gl.uniform1f(u('DOT'), o.dot); gl.uniform1i(u('MODE'), o.mono ? 1 : 0); gl.uniform2f(u('G'), ...o.ghost);
  gl.uniform1f(u('FADE'), o.fade); gl.uniform1f(u('SS'), o.ss);
  // Tiles keep a software GPU from hitting its watchdog.
  gl.enable(gl.SCISSOR_TEST);
  for (let y = 0; y < h; y += 128) for (let x = 0; x < w; x += 128) { gl.scissor(x, y, 128, 128); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish(); }
  return c;
}
