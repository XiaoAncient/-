// 著色器（GLSL）。光的顏色、霧、天空的樣子集中在 LOOK，要改氣氛改這裡
import { NIGHT } from './fdata.js';

export const LOOK = {
  // 夜晚，和原版一樣：只有自己的燈照得到的地方亮（lamp），外面只剩一點月光
  // 月亮：從哪裡來（x 東、高度、y 南）
  sun: [0.66, 0.5, 0.46],
  sunCol: [0.15, 0.2, 0.29],
  skyUp: [0.03, 0.039, 0.056], // 天光（往上的面）
  skyDown: [0.012, 0.0135, 0.0155], // 地面反射上來的光
  room: [0.0045, 0.0045, 0.005], // 室內最暗的地方還剩多少
  zenith: [0.0035, 0.006, 0.0125],
  horizon: [0.017, 0.024, 0.034],
  haze: [0.0105, 0.0145, 0.02], // 霧
  hazeSun: [0.03, 0.042, 0.06], // 往月亮看的霧
  lamp: [1.5, 1.4, 1.2], // 自己的燈
  flash: [7.5, 4.6, 2.1], // 槍口的火光照到旁邊
  exposure: 0.62,
};

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2DArrayShadow; precision highp sampler2D;
`;
const VEC = (n, v) => `const vec3 ${n}=vec3(${v.map((x) => x.toFixed(4)).join(',')});\n`;
const sl = Math.hypot(...LOOK.sun);
export const SUN = LOOK.sun.map((v) => v / sl);

const n2 = (v) => v.toFixed(4);
const COMMON = `
#define KEEP6 ${n2(NIGHT.keep[0])}
#define KEEP1 ${n2(NIGHT.keep[1])}
#define FADE ${n2(NIGHT.fade)}
#define DIM ${n2(NIGHT.edge)}
${VEC('SUN', SUN)}${VEC('SUNCOL', LOOK.sunCol)}${VEC('SKYUP', LOOK.skyUp)}${VEC('SKYDN', LOOK.skyDown)}${VEC('ROOM', LOOK.room)}${VEC('ZEN', LOOK.zenith)}${VEC('HOR', LOOK.horizon)}${VEC('HAZE', LOOK.haze)}${VEC('HAZESUN', LOOK.hazeSun)}${VEC('LAMP', LOOK.lamp)}${VEC('FLASH', LOOK.flash)}
uniform vec3 eye; uniform float far; uniform float time; uniform sampler2D noise;
uniform sampler2DArrayShadow shTex; uniform mat4 shM[3]; uniform vec3 shR; uniform int shN; uniform float vol;
uniform vec4 beam; uniform vec3 beamF; uniform vec3 beamO; uniform vec4 pts[6]; // beam：照多遠、角度裡外的 cos、多亮；beamO：燈在哪裡；pts：槍口火光、火、爆炸
vec3 gP; // 正在算的這一點
// 自己的燈，和原版的視野一樣：近的全亮、六成遠還有九成、最遠剩一半多，再過去很快就黑
float lamp(vec3 p){ vec3 v=p-eye; float d=length(v); float k=d/beam.x; float a=k<0.6?mix(1.0,KEEP6,k/0.6):mix(KEEP6,KEEP1,min(1.0,(k-0.6)/0.4));
  a*=1.0-smoothstep(1.0,FADE,k); a*=mix(DIM,1.0,smoothstep(beam.y,beam.z,dot(v,beamF)/max(d,1e-3))); return a*mix(0.5,1.0,smoothstep(0.4,4.5,d))*beam.w; }
vec3 lights(vec3 N){ // 燈和火光照在這一點
  vec3 c=LAMP*lamp(gP)*(0.26+0.74*max(dot(N,normalize(beamO-gP)),0.0));
  for(int i=0;i<6;i++){ if(pts[i].w<=0.0) continue; vec3 v=pts[i].xyz-gP; float d2=dot(v,v); c+=FLASH*pts[i].w*(0.3+0.7*max(dot(N,v)*inversesqrt(d2+1e-4),0.0))/(1.0+d2*0.3); }
  return c; }
float phase(float c){ return 0.10+0.5*pow(max(c,0.0),5.0)+0.9*pow(max(c,0.0),40.0); }
vec3 skyBase(vec3 d){
  float h=max(d.y,0.0); float c=max(dot(d,SUN),0.0);
  vec3 s=mix(HOR,ZEN,1.0-exp(-h*3.6));
  s+=vec3(0.03,0.04,0.056)*(pow(c,5.0)*0.4*(1.0-h)+pow(c,48.0)*0.9);
  return s; }
float haze(float d,float y0,float y1){ // 低的地方霧比較濃
  float t=d/far; float low=exp(-max(0.0,min(y0,y1))*0.12)*0.55+exp(-max(0.0,(y0+y1)*0.5)*0.12)*0.45;
  return 1.0-exp(-pow(t*1.55,1.7)*mix(0.7,1.0,low)); }
vec3 fogCol(vec3 v){ float c=dot(v,SUN); return HAZE+HAZESUN*(0.09+0.42*pow(max(c,0.0),4.0))*(1.0-vol*0.55); }
vec3 fog(vec3 col,vec3 p){ vec3 v=p-eye; float d=length(v); return mix(col,fogCol(v/max(d,1e-3)),haze(d,eye.y,p.y)); }
const vec2 PD[8]=vec2[8](vec2(-.7,.1),vec2(.45,.62),vec2(.1,-.75),vec2(-.35,-.5),vec2(.75,-.25),vec2(-.3,.75),vec2(.2,.15),vec2(-.9,-.35));
float shOne(int c,vec3 p,float r,float rot){
  vec4 q=shM[c]*vec4(p,1.0); vec3 s=q.xyz*0.5+0.5;
  if(any(greaterThan(abs(s-0.5),vec3(0.497)))) return 1.0;
  float t=1.0/float(textureSize(shTex,0).x); float a=0.0; float cs=cos(rot),sn=sin(rot); mat2 R=mat2(cs,sn,-sn,cs);
  for(int i=0;i<8;i++) a+=texture(shTex,vec4(s.xy+R*PD[i]*r*t,float(c),s.z));
  return a/8.0; }
float shadow(vec3 p,vec3 n){
  if(shN<1) return 1.0;
  float d=distance(p,eye); float rot=texture(noise,gl_FragCoord.xy/256.0).a*6.283;
  int c=d<shR.x*0.9?0:d<shR.y*0.9?1:2; if(c>=shN) return 0.55;
  float b=c==0?0.018:c==1?0.05:0.16;
  float s=shOne(c,p+n*b*1.6+SUN*b,c==0?2.2:1.7,rot);
  float e=c==0?shR.x:c==1?shR.y:shR.z; float f=smoothstep(e*0.78,e*0.9,d);
  if(f>0.0){ float s2=c+1<shN?shOne(c+1,p+n*(c==0?0.08:0.25)+SUN*(c==0?0.05:0.16),1.7,rot):0.55; s=mix(s,s2,f); }
  return s; }
float ggx(vec3 N,vec3 V,vec3 L,float r){ vec3 H=normalize(V+L); float a=r*r; a*=a; float nh=max(dot(N,H),0.0); float nl=max(dot(N,L),0.0); float nv=max(dot(N,V),0.05);
  float d=nh*nh*(a-1.0)+1.0; float k=(r+1.0)*(r+1.0)/8.0; return a/(3.1416*d*d)/(4.0*(nl*(1.0-k)+k)*(nv*(1.0-k)+k)); }
vec3 lit(vec3 alb,vec3 N,vec3 G,vec3 V,float rough,float metal,float sky,float sh){
  float nl=max(dot(N,SUN),0.0)*smoothstep(-0.05,0.12,dot(G,SUN)); vec3 f0=mix(vec3(0.04),alb,metal);
  float nv=max(dot(N,V),0.0); vec3 F=f0+(1.0-f0)*pow(1.0-nv,5.0)*(1.0-rough)*0.7;
  vec3 amb=mix(SKYDN,SKYUP,N.y*0.5+0.5)*sky*sky+ROOM*(0.7+0.3*N.y);
  vec3 dif=alb*(1.0-metal);
  vec3 c=dif*(amb+SUNCOL*0.32*nl*sh+lights(N));
  { vec3 L=normalize(beamO-gP); float k=max(dot(N,L),0.0); if(k>0.0) c+=LAMP*lamp(gP)*k*min(ggx(N,V,L,max(rough,0.2)),6.0)*f0*0.55; }
  c+=SUNCOL*nl*sh*min(ggx(N,V,SUN,max(rough,0.12)),12.0)*f0*0.9;
  vec3 R=reflect(-V,N); vec3 env=mix(SKYDN*0.6,mix(skyBase(R),SKYUP*0.8,rough),smoothstep(-0.25,0.3,R.y));
  c+=env*F*(sky*sky+0.05)*mix(1.0,0.35,rough);
  return c; }
vec3 bump(vec3 N,vec3 m,vec3 p,vec2 uv,float k){
  vec3 a=dFdx(p),b=dFdy(p); vec2 u=dFdx(uv),v=dFdy(uv); vec3 bp=cross(b,N),ap=cross(N,a);
  vec3 T=bp*u.x+ap*v.x; vec3 B=bp*u.y+ap*v.y; float i=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
  m.xy=(m.xy*2.0-1.0)*k; float z=sqrt(max(0.05,1.0-dot(m.xy,m.xy))); return normalize(T*i*m.x-B*i*m.y+N*z); }
`;

// 頂點：一般的網格、會動的零件（model）、同一個模型畫很多次（ip、is）都用這一支
const VS = `
layout(location=0) in vec3 pos; layout(location=1) in vec4 nw; layout(location=2) in vec2 uv; layout(location=3) in vec4 col; layout(location=4) in float layer;
layout(location=5) in vec4 ip; layout(location=6) in vec4 is;
uniform mat4 vp; uniform mat4 model; uniform float time; uniform vec3 eyeV; uniform float fade;
out vec3 vP; out vec3 vN; out vec2 vUv; out vec4 vCol; flat out int vL; out vec3 vO;
void main(){
  vO=pos; vec3 p=pos*is.xyx; float c=cos(ip.w),s=sin(ip.w);
  p=vec3(p.x*c-p.z*s,p.y,p.x*s+p.z*c); vec3 n=vec3(nw.x*c-nw.z*s,nw.y,nw.x*s+nw.z*c);
  if(fade>0.0){
    float d=distance(ip.xz,eyeV.xz);
    p*=1.0-smoothstep(fade*0.6,fade,d);
    // 趴著的時候：身邊的草壓低，才看得到前面
    p.y*=mix(1.0,mix(0.22,0.6,smoothstep(2.0,16.0,d)),1.0-smoothstep(0.45,0.9,eyeV.y));
  }
  p+=ip.xyz;
  if(nw.w>0.0){ float g=0.6+0.4*sin(time*0.7+p.x*0.05+p.z*0.04);
    p.xz+=nw.w*g*vec2(sin(time*1.7+p.x*0.6+p.y*0.4),cos(time*1.3+p.z*0.7+p.y*0.3))*0.09+nw.w*vec2(sin(time*4.1+p.x*5.0),cos(time*3.7+p.z*5.0))*0.018; }
  vec4 w=model*vec4(p,1.0); vP=w.xyz; vN=mat3(model)*n; vUv=uv; vCol=vec4(col.rgb*(255.0/128.0)*is.z,col.a*is.w); vL=int(layer+0.5);
  gl_Position=vp*w; }`;

const FS = `
in vec3 vP; in vec3 vN; in vec2 vUv; in vec4 vCol; flat in int vL;
uniform sampler2DArray tex; uniform sampler2DArray nrm; uniform vec3 tint; uniform float skyMul; uniform float noShade;
in vec3 vO; uniform vec4 wound[4]; uniform int wounds; uniform float wet; uniform float grime;
layout(location=0) out vec4 o;
void main(){
  vec3 uvl=vec3(vUv,float(vL)); vec4 t=texture(tex,uvl); vec3 m=texture(nrm,uvl).xyz;
  gP=noShade>0.5?eye+(vP-eye)*8.0:vP; // 手上的槍離燈太近：當成在幾公尺外來算，才看得清楚手的動作
  vec3 V=normalize(eye-vP); vec3 G=normalize(vN);
#ifdef LEAF
  float lod=max(0.0,log2(max(length(dFdx(vUv)),length(dFdy(vUv)))*512.0)); float a=t.a*(1.0+lod*0.22);
  a=(a-0.42)/max(fwidth(a),0.0001)+0.5; if(a<0.35) discard;
  if(dot(G,V)<0.0) G=normalize(G-V*dot(G,V)*1.2);
  vec3 N=normalize(G+vec3((m.x-0.5)*0.9,(m.y-0.5)*0.5,0.0));
  float sh=shadow(vP,vec3(0.0));
  vec3 alb=t.rgb*vCol.rgb*vec3(1.10,1.0,0.76); float sky=vCol.a*skyMul;
  float wrap=clamp(dot(N,SUN)*0.6+0.4,0.0,1.0); float back=pow(max(dot(-V,SUN),0.0),3.0);
  vec3 sl=mix(SUNCOL,vec3(dot(SUNCOL,vec3(0.34))),0.4);
  vec3 c=alb*(mix(SKYDN,SKYUP,N.y*0.5+0.5)*sky*sky+ROOM*0.5+sl*0.30*sh*wrap+lights(N)*0.42)+alb*vec3(1.02,1.1,0.7)*sl*sh*(0.07+0.42*back)*sky;
  o=vec4(fog(c,vP),clamp(a,0.0,1.0));
#else
  float mt=clamp(t.a*2.0-1.0,0.0,1.0); vec3 N=bump(G,m,vP,vUv,1.0);
  float sh=noShade>0.5?shadow(eye,vec3(0.0)):shadow(vP,G);
  vec3 alb=t.rgb*vCol.rgb*tint; float rough=mix(m.z,0.24,wet);
  if(grime>0.0){ float g=texture(noise,vO.xy*0.9+vO.z*0.6).r; alb=mix(alb,alb*vec3(0.55,0.46,0.36)+vec3(0.012,0.009,0.006),smoothstep(0.42,0.72,g)*grime); }
  if(wounds>0){ // 衣服上的血：中間是彈孔，往外暈開
    float n=texture(noise,vO.xy*2.6+vO.z*1.9).r-0.5; float n2=texture(noise,vO.zy*9.0+vO.x*7.0).g-0.5; float b=0.0; float hole=0.0;
    for(int i=0;i<wounds;i++){ vec3 q=vO-wound[i].xyz; q.y*=q.y<0.0?0.62:1.0; float d=length(q); float e=d/abs(wound[i].w)+n*1.1+n2*0.35; b=max(b,smoothstep(1.0,0.62,e)); if(wound[i].w>0.0) hole=max(hole,smoothstep(0.014,0.008,d+n2*0.012)); }
    alb=mix(alb,mix(vec3(0.062,0.0035,0.003),alb*vec3(0.25,0.02,0.02),0.35),b*0.94); alb=mix(alb,vec3(0.02,0.002,0.002),hole); rough=mix(rough,0.3,b*0.8); mt*=1.0-b; }
  vec3 c=lit(alb,N,G,V,rough,mt,vCol.a*skyMul,sh);
  o=vec4(noShade>0.5?c:fog(c,vP),1.0);
#endif
}`;

// 地面：草地、泥土、落葉、碎石、柏油照「哪一格是什麼」混在一起，邊界用雜訊打散；泥地有水窪，河是水
const GROUND = `
in vec3 vP; in vec3 vN; in vec2 vUv; in vec4 vCol; flat in int vL;
uniform sampler2DArray tex; uniform sampler2DArray nrm; uniform sampler2D floorT; uniform vec2 mapSize;
layout(location=0) out vec4 o;
float mirror(vec3 R,vec3 p){ // 水面倒影裡的樹林
  float a=atan(R.z,R.x)*0.159155; float h=0.13+0.13*textureLod(noise,vec2(a*6.0+p.x*0.002,0.3),0.0).r+0.05*textureLod(noise,vec2(a*38.0,0.7),0.0).g; return smoothstep(h-0.02,h+0.03,R.y); }
void main(){
  gP=vP; vec2 p=vP.xz; vec4 n1=texture(noise,p*0.021),n2=texture(noise,p*0.13),n3=texture(noise,p*0.0047);
  vec2 q=clamp(p+(n2.xy-0.5)*1.5+(n1.xy-0.5)*1.0,vec2(0.0),mapSize)-0.5; vec2 f=fract(q); ivec2 i=ivec2(floor(q)); ivec2 mx=ivec2(mapSize)-1; f=smoothstep(0.1,0.9,f);
  float w[6]; for(int k=0;k<6;k++) w[k]=0.0; float woods=0.0,damp=0.0;
  for(int k=0;k<4;k++){ ivec2 d=ivec2(k&1,k>>1); vec4 t=texelFetch(floorT,clamp(i+d,ivec2(0),mx),0); float a=(d.x==1?f.x:1.0-f.x)*(d.y==1?f.y:1.0-f.y);
    w[int(t.r*255.0+0.5)]+=a; woods+=t.g*a; damp+=t.b*a; }
  float water=smoothstep(0.42,0.6,w[5]);
  float leafy=clamp(woods*1.5+(n1.b-0.5)*0.9,0.0,1.0)*w[0]; w[2]+=leafy; w[0]-=leafy; // 樹多的地方是落葉和泥土
  float bare=smoothstep(0.56,0.7,n3.r*0.55+n1.g*0.45)*w[0]*0.75; w[1]+=bare; w[0]-=bare;
  w[1]+=w[5]; vec2 gx=dFdx(p),gy=dFdy(p); vec3 alb=vec3(0.0); vec3 nm=vec3(0.0); float tot=0.0; vec3 V=normalize(eye-vP); float dist=distance(eye,vP);
  float sc[5]=float[5](0.4545,0.4167,0.4545,0.625,0.3333); int ly[5]=int[5](0,1,2,3,7);
  for(int k=0;k<5;k++){ if(w[k]<0.02) continue; float s=sc[k]; vec3 u=vec3(p*s,float(ly[k]));
    vec4 t=textureGrad(tex,u,gx*s,gy*s); vec3 m=textureGrad(nrm,u,gx*s,gy*s).xyz;
    if(dist>14.0){ vec4 t2=textureGrad(tex,vec3(p.yx*s*0.31+0.37,u.z),gx*s*0.31,gy*s*0.31); t.rgb=mix(t.rgb,t2.rgb,0.5*smoothstep(14.0,40.0,dist)); } // 遠的地方不要看出重複
    float a=pow(w[k],1.5)*(0.25+dot(t.rgb,vec3(2.2))); alb+=t.rgb*a; nm+=m*a; tot+=a; }
  alb/=tot; nm/=tot;
  alb*=0.62+0.76*mix(n1.b,n3.g,0.55); alb=mix(alb,alb*vec3(1.12,1.02,0.72),smoothstep(0.45,0.75,n3.b)*w[0]);
  float mud=clamp(w[1]+w[3]*0.25,0.0,1.0);
  float lowq=n1.r*0.6+n2.b*0.25+n3.a*0.35; float wet=smoothstep(0.60,0.70,lowq+damp*0.35)*mud; float pud=smoothstep(0.715,0.745,lowq+damp*0.3-dot(alb,vec3(0.25)))*mud*(1.0-water);
  alb*=1.0-0.45*wet; float rough=mix(nm.z,0.35,wet);
  vec3 G=vec3(0.0,1.0,0.0); vec2 b=(nm.xy*2.0-1.0)*(1.0-pud); vec3 N=normalize(vec3(b.x,1.0,-b.y));
  float sh=shadow(vP,G); vec3 c=lit(alb,N,G,V,rough,0.0,vCol.a,sh);
  float wa=max(water,pud*0.92);
  if(wa>0.01){ float d1=water; vec2 fl=vec2(0.15,1.0)*time*0.05;
    vec3 r1=texture(noise,p*0.09+fl).rgb-0.5,r2=texture(noise,p.yx*0.21-fl*1.3).rgb-0.5; vec2 rp=(r1.xy*0.16+r2.xy*0.1)*mix(0.12,1.0,d1); vec3 W=normalize(vec3(rp.x,1.0,rp.y));
    float fr=0.03+0.97*pow(1.0-max(dot(W,V),0.0),5.0); vec3 R=reflect(-V,W); R.y=abs(R.y);
    vec3 ref=mix(vec3(0.002,0.0026,0.003),skyBase(R),mirror(R,vP)); ref=mix(ref*0.12,ref,vCol.a*vCol.a);
    vec3 deep=mix(alb*0.35*(SKYUP*vCol.a+SUNCOL*0.2*sh+lights(G)),vec3(0.030,0.040,0.028)*(SKYUP+SUNCOL*0.25*sh+lights(G)*0.8),smoothstep(0.55,1.0,w[5])*d1);
    vec3 wc=mix(deep,ref,clamp(fr+0.04,0.0,1.0))+SUNCOL*sh*min(ggx(W,V,SUN,0.1),40.0)*0.05; c=mix(c,wc,wa); }
  o=vec4(fog(c,vP),1.0); }`;

const FULL = `out vec2 vQ; void main(){ vec2 q=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); vQ=q; gl_Position=vec4(q*2.0-1.0,1.0,1.0); }`;

const SKY = `
in vec2 vQ; uniform mat3 cam; uniform vec2 tanF; layout(location=0) out vec4 o;
void main(){ vec2 q=vQ*2.0-1.0; vec3 d=normalize(cam*vec3(q.x*tanF.x,q.y*tanF.y,1.0));
  vec3 c=skyBase(d); float cs=max(dot(d,SUN),0.0);
  if(d.y>0.015){ vec2 p=d.xz/(d.y+0.12); vec2 t=vec2(time*0.0006,0.0);
    float a=texture(noise,p*0.055+t).r*0.55+texture(noise,p*0.17+t*2.0).g*0.27+texture(noise,p*0.5+t*3.0).b*0.13+texture(noise,p*1.6).r*0.05;
    float up=texture(noise,(p+SUN.xz*0.35)*0.055+t).r*0.55+texture(noise,(p+SUN.xz*0.35)*0.17+t*2.0).g*0.27+0.09;
    float m=smoothstep(0.50,0.66,a)*smoothstep(0.015,0.16,d.y); float li=clamp(0.75+(a-up)*4.0,0.25,1.25);
    vec3 cl=mix(vec3(0.007,0.0095,0.014),vec3(0.032,0.041,0.056),li)+vec3(0.05,0.066,0.09)*pow(cs,10.0)*(1.0-m*0.6);
    vec2 q2=d.xz/(d.y+0.4)*170.0; vec2 sf=fract(q2)-0.5; float sr=texelFetch(noise,ivec2(floor(q2))&255,0).a; c+=vec3(0.5,0.58,0.72)*smoothstep(0.991,1.0,sr)*smoothstep(0.42,0.05,length(sf))*smoothstep(0.03,0.35,d.y); // 星星
    c=mix(c,cl,m*0.88); float ci=texture(noise,vec2(p.x*0.03+p.y*0.012,p.y*0.16)).b; c=mix(c,vec3(0.024,0.031,0.043),smoothstep(0.5,0.85,ci)*0.35*(1.0-m)); }
  c+=vec3(2.6,2.75,2.9)*smoothstep(0.99972,0.99980,cs)*(0.72+0.4*texture(noise,d.xy*3.0).r)+vec3(0.10,0.125,0.16)*pow(cs,700.0);
  float az=atan(d.z,d.x)*0.159155; vec3 fc=fogCol(d); // 遠山，一層一層越遠越淡
  for(int k=0;k<3;k++){ float K=float(k); float h=0.16-K*0.045; h*=0.45+1.1*textureLod(noise,vec2(az*(2.0+K)+K*0.31,0.11+K*0.27),0.0).r; h+=0.018*textureLod(noise,vec2(az*(19.0+K*19.0),0.5+K*0.1),0.0).g;
    float e=fwidth(d.y)+0.001; float m=1.0-smoothstep(h-e,h+e,d.y); vec3 mc=mix(vec3(0.003,0.0042,0.0055),fc,0.80-K*0.16); c=mix(c,mix(fc,mc,smoothstep(-0.05,h,d.y)*0.8+0.2),m); }
  c=mix(c,fc,(1.0-smoothstep(-0.02,0.10,d.y))*0.75);
  o=vec4(c,1.0); }`;

// 發光、半透明的東西：火光、煙、火花、子彈
const FXVS = `layout(location=0) in vec3 pos; layout(location=1) in vec2 uv; layout(location=2) in vec4 col; layout(location=3) in float kind; uniform mat4 vp; out vec2 vUv; out vec4 vCol; out float vK; out vec3 vP;
void main(){ vUv=uv; vCol=col; vK=kind; vP=pos; gl_Position=vp*vec4(pos,1.0); }`;
const FXFS = `in vec2 vUv; in vec4 vCol; in float vK; in vec3 vP; layout(location=0) out vec4 o;
void main(){ gP=vP; vec2 q=vUv*2.0-1.0; float r=length(q); int k=int(vK+0.5);
  if(k==0){ o=vec4(vCol.rgb*(1.0-q.y*q.y),0.0)*smoothstep(1.0,0.2,abs(q.x)); return; } // 子彈的線（加亮）
  float n=texture(noise,vUv*0.35+vCol.a*0.7+vP.xz*0.05).r;
  if(k==1){ float a=atan(q.y,q.x); float s=pow(abs(sin(a*2.5+vCol.a*9.0)),3.0)*0.55+0.4+n*0.3; float g=smoothstep(s,0.0,r); o=vec4(vCol.rgb*(g*g*1.3+exp(-r*r*9.0)*1.2),0.0); return; } // 槍口火光
  if(k==2){ float a=smoothstep(1.0,0.1,r+(n-0.5)*0.9)*vCol.a; vec3 c=vCol.rgb*(SKYUP*0.8+SUNCOL*0.14*(1.0+2.0*phase(dot(normalize(vP-eye),SUN)))+LAMP*lamp(vP)*0.4); c=fog(c,vP); o=vec4(c*a,a); return; } // 煙、塵土
  if(k==4){ // 地上、牆上的血（vCol：看得到多少天空、多乾、濃度）
    vec2 w=vP.xz+vP.y*vec2(0.7,1.3); float n1=texture(noise,w*0.55).r-0.5; float n2=texture(noise,w*2.3).g-0.5; float e=r+n1*1.0+n2*0.45; float a=smoothstep(0.86,0.74,e)*vCol.a; if(a<0.01) discard;
    vec3 N=normalize(cross(dFdx(vP),dFdy(vP))); vec3 V=normalize(eye-vP); if(dot(N,V)<0.0) N=-N; N=normalize(N+vec3(n2,0.0,n1)*0.10);
    vec3 alb=mix(vec3(0.045,0.0014,0.0010),vec3(0.085,0.0030,0.0022),smoothstep(0.45,0.85,e)); alb=mix(alb,vec3(0.022,0.005,0.0035),vCol.g);
    vec3 c=lit(alb,N,N,V,mix(0.27,0.65,vCol.g),0.0,vCol.r,shadow(vP,N)); c=fog(c,vP); a*=0.95; o=vec4(c*a,a); return; }
  float a=smoothstep(1.0,0.75,r)*vCol.a; o=vec4(vCol.rgb*(SKYUP+SUNCOL*0.25+LAMP*lamp(vP)*0.7)*a,a); }`; // 碎屑、血

const DEPTH_FS = `in vec2 vUv; flat in int vL; uniform sampler2DArray tex; void main(){
#ifdef LEAF
 if(texture(tex,vec3(vUv,float(vL))).a<0.38) discard;
#endif
}`;

// 半解析度：陽光穿過樹林、窗戶的光束＋角落的暗影（r：光束、g：暗影）
const RAYS = `
in vec2 vQ; uniform sampler2D depth; uniform mat3 cam; uniform vec2 tanF; uniform vec2 zz; uniform int steps; layout(location=0) out vec4 o;
float lin(float d){ return zz.x/(zz.y-d); }
vec3 vpos(vec2 u,float z){ return vec3((u*2.0-1.0)*tanF*z,z); }
void main(){
  float raw=texture(depth,vQ).r; if(raw<0.02){ o=vec4(0.0,1.0,0.0,1.0); return; } // 手上的槍
  float z=lin(raw); vec3 P=vpos(vQ,z); vec3 dir=cam*normalize(P); float L=min(length(P),min(far,shN>2?shR.z:shR.y)*0.92);
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))); float a=0.0;
  for(int i=0;i<steps;i++){ float t=(float(i)+j)/float(steps); t=t*t*L; float dt=2.0*sqrt(t/L)*L/float(steps); vec3 p=eye+dir*t; float d=distance(p,eye); int c=d<shR.x*0.85?0:d<shR.y*0.85?1:min(2,shN-1);
    vec3 s=(shM[c]*vec4(p,1.0)).xyz*0.5+0.5; float v=texture(shTex,vec4(s.xy,float(c),s.z)); a+=v*dt*exp(-max(p.y,0.0)*0.09)*exp(-t*0.012); }
  float ao=1.0;
  if(z<70.0){ vec3 N=normalize(cross(dFdx(P),dFdy(P))); if(dot(N,P)>0.0) N=-N; float r=0.55; float oc=0.0; float an=j*6.283;
    for(int i=0;i<10;i++){ float k=(float(i)+0.5)/10.0; float A=an+float(i)*2.4; vec2 u=vQ+vec2(cos(A),sin(A))*r*k/(z*tanF*2.0); float r2=texture(depth,u).r; if(r2<0.02) continue; vec3 D=vpos(u,lin(r2))-P; float l=dot(D,D); oc+=max(0.0,dot(D,N)-0.02*z*0.15-0.01)/(l+0.02)*smoothstep(r*r*2.0,0.0,l); }
    ao=clamp(1.0-oc*0.17*1.3,0.0,1.0); ao=mix(ao,1.0,smoothstep(45.0,70.0,z)); }
  o=vec4(a*0.02,ao,min(z/100.0,1.0),1.0); }`;
const BLUR = `in vec2 vQ; uniform sampler2D src; uniform vec2 dir; layout(location=0) out vec4 o;
void main(){ vec3 c=texture(src,vQ).rgb; vec2 a=c.rg; float w=1.0; for(int i=-3;i<=3;i++){ if(i==0) continue; vec3 s=texture(src,vQ+dir*float(i)*1.4).rgb; float k=exp(-abs(s.b-c.b)/(0.004+c.b*0.06))*exp(-float(i*i)*0.12); a+=s.rg*k; w+=k; } o=vec4(a/w,c.b,1.0); }`;
const DOWN = `in vec2 vQ; uniform sampler2D src; uniform float first; layout(location=0) out vec4 o;
void main(){ vec2 t=1.0/vec2(textureSize(src,0)); vec3 c=vec3(0.0); for(int i=0;i<4;i++){ vec2 d=vec2(i&1,i>>1)*2.0-1.0; vec3 s=texture(src,vQ+d*t).rgb; if(first>0.5){ s=min(s,vec3(24.0)); float l=max(s.r,max(s.g,s.b)); s*=max(0.0,l-1.15)/max(l,1e-3)/(1.0+l*0.05); } c+=s; } o=vec4(c*0.25,1.0); }`;
const UP = `in vec2 vQ; uniform sampler2D src; layout(location=0) out vec4 o;
void main(){ vec2 t=1.0/vec2(textureSize(src,0)); vec3 c=texture(src,vQ).rgb*4.0; for(int i=0;i<4;i++){ vec2 d=vec2(i&1,i>>1)*2.0-1.0; c+=texture(src,vQ+d*t).rgb*2.0; vec2 e=i<2?vec2(float(i)*2.0-1.0,0.0):vec2(0.0,float(i)*2.0-5.0); c+=texture(src,vQ+e*t*2.0).rgb; } o=vec4(c/16.0,1.0); }`;
const FINAL = `in vec2 vQ; uniform sampler2D src; uniform sampler2D bloom; uniform sampler2D rays; uniform mat3 cam; uniform vec2 tanF; uniform float expo; uniform float dead; uniform vec2 px; layout(location=0) out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
void main(){ vec3 c=texture(src,vQ).rgb;
  vec3 b=texture(src,vQ+vec2(px.x,0.0)).rgb+texture(src,vQ-vec2(px.x,0.0)).rgb+texture(src,vQ+vec2(0.0,px.y)).rgb+texture(src,vQ-vec2(0.0,px.y)).rgb; b=min(b*0.25,vec3(8.0)); c=max(c+clamp(c-b,-0.12,0.12)*0.3,0.0); // 稍微銳利一點
  if(vol>0.5){ vec2 r=texture(rays,vQ).rg; float l=dot(c,vec3(0.3,0.5,0.2)); c*=mix(r.g,1.0,smoothstep(0.6,2.2,l)); vec3 d=normalize(cam*vec3((vQ*2.0-1.0)*tanF,1.0)); c+=HAZESUN*r.r*(0.16+1.05*phase(dot(d,SUN))); }
  c+=texture(bloom,vQ).rgb*0.09; c*=expo;
  c=aces(c); float l=dot(c,vec3(0.2126,0.7152,0.0722));
  c=mix(vec3(l),c,0.88); c=mix(c*vec3(0.95,1.0,1.06),c*vec3(1.05,1.0,0.93),smoothstep(0.1,0.75,l)); // 暗的偏冷、亮的偏暖
  vec2 q=vQ-0.5; c*=1.0-dot(q,q)*0.62; c=pow(clamp(c,0.0,1.0),vec3(1.0/2.2)); c=mix(c,c*c*(3.0-2.0*c),0.22);
  c+=(texture(noise,gl_FragCoord.xy/256.0+fract(time*vec2(7.3,3.1))).a-0.5)*0.022; c=mix(c,vec3(dot(c,vec3(0.33)))*0.6,dead*0.7);
  o=vec4(c,1.0); }`;

export const SHADERS = {
  solid: [HEAD + VS, HEAD + COMMON + FS],
  leaf: [HEAD + VS, `${HEAD}#define LEAF\n${COMMON}${FS}`],
  ground: [HEAD + VS, HEAD + COMMON + GROUND],
  depth: [HEAD + VS, HEAD + DEPTH_FS],
  depthLeaf: [HEAD + VS, `${HEAD}#define LEAF\n${DEPTH_FS}`],
  sky: [HEAD + FULL, HEAD + COMMON + SKY],
  fx: [HEAD + FXVS, HEAD + COMMON + FXFS],
  rays: [HEAD + FULL, HEAD + COMMON + RAYS],
  blur: [HEAD + FULL, HEAD + BLUR],
  down: [HEAD + FULL, HEAD + DOWN],
  up: [HEAD + FULL, HEAD + UP],
  final: [HEAD + FULL, HEAD + COMMON + FINAL],
};
