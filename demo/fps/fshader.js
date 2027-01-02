// 著色器（GLSL）：黑色墨線＋平塗，像漫畫。沒有影子、反光，顏色只分幾階
// 光的顏色、霧、天空集中在 LOOK，線的粗細、顏色分幾階集中在 INK，要改氣氛改這裡
import { NIGHT } from './fdata.js';

export const LOOK = {
  // 夜晚，和原版一樣：只有自己的燈照得到的地方亮（lamp），外面只剩一點月光
  sun: [0.66, 0.5, 0.46], // 月亮：從哪裡來（x 東、高度、y 南）
  moon: [0.018, 0.024, 0.035], // 朝著月亮的面多亮多少
  skyUp: [0.03, 0.039, 0.056], // 天光（往上的面）
  skyDown: [0.0135, 0.0155, 0.0185], // 其他面
  room: [0.005, 0.005, 0.0055], // 室內最暗的地方還剩多少
  home: [0.8, 0.68, 0.48], // 安全屋的燈（最亮的地方），測試房間「全亮」也用這個顏色
  zenith: [0.007, 0.011, 0.02], // 天空三層：最上面
  horizon: [0.0135, 0.0185, 0.0275], // 最下面
  cloud: [0.0045, 0.0062, 0.0098],
  haze: [0.0085, 0.012, 0.017], // 遠處的霧
  lamp: [0.86, 0.79, 0.66], // 自己的燈
  flash: [6.5, 4.0, 1.9], // 槍口的火光照到旁邊
  exposure: 0.62,
};
export const INK = {
  width: 800, // 畫面每幾點高，線就多一點粗
  edge: [0.75, 1.5], // 深度差多少開始有線、多少全黑
  leaf: [90, 170], // 樹葉的（線少一點，不然整片都是黑的）
  far: [18, 46, 0.75], // 幾公尺外線開始變淡、到幾公尺、最後淡掉多少
  dark: [0.74, 0.8], // 材質比平均暗多少算暗的那一階、乘多少
  light: [1.34, 1.16],
  color: 0.86, // 顏色多鮮豔（1 = 和材質照片一樣）
  shade: 0.37, // 沒有正對燈的面剩多亮
};

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2D;
`;
const n2 = (v) => v.toFixed(4);
const VEC = (n, v) => `const vec3 ${n}=vec3(${v.map(n2).join(',')});\n`;
const sl = Math.hypot(...LOOK.sun);
export const SUN = LOOK.sun.map((v) => v / sl);

const deg = (v) => Math.cos((v * Math.PI) / 180);
const COMMON = `
const vec2 MC=vec2(${n2(deg((NIGHT.core.cone[0] + NIGHT.core.soft) / 2))},${n2(deg((NIGHT.core.cone[0] - NIGHT.core.soft) / 2))}); // 隊友的光圈
${VEC('SUN', SUN)}${VEC('MOON', LOOK.moon)}${VEC('SKYUP', LOOK.skyUp)}${VEC('SKYDN', LOOK.skyDown)}${VEC('ROOM', LOOK.room)}${VEC('HOMEC', LOOK.home)}${VEC('ZEN', LOOK.zenith)}${VEC('HOR', LOOK.horizon)}${VEC('CLOUD', LOOK.cloud)}${VEC('HAZE', LOOK.haze)}${VEC('LAMP', LOOK.lamp)}${VEC('FLASH', LOOK.flash)}
uniform vec3 eye; uniform float home; uniform float day; uniform float far; uniform float time; uniform sampler2D noise;
uniform vec4 beam; uniform vec3 core; uniform vec4 mates[3]; uniform vec4 mateF[3]; uniform vec3 beamF; uniform vec3 beamO; uniform vec4 pts[6]; uniform vec4 mist; uniform float gloom; // mist：濃霧回合的顏色、看多遠；gloom：停電，天光和底光少掉幾成
// beam：照多遠、角度裡外的 cos、多亮；core：手電筒的光圈，角度裡外的 cos、多亮；mates：隊友的燈在哪裡、多亮，mateF：朝哪裡、照多遠；beamO：燈在哪裡；pts：槍口火光、火、爆炸
vec3 gP; // 正在算的這一點
// 自己的燈：中間一圈亮的往前照，外面到原版看得到的範圍都還有一點光。遠近和原版的視野一樣：六成遠還有九成、最遠剩一半多，再過去很快就黑
float lamp(vec3 p){ vec3 v=p-eye; float d=length(v); float k=d/beam.x; float a=k<0.6?mix(1.0,${n2(NIGHT.keep[0])},k/0.6):mix(${n2(NIGHT.keep[0])},${n2(NIGHT.keep[1])},min(1.0,(k-0.6)/0.4));
  a*=1.0-smoothstep(1.0,${n2(NIGHT.fade)},k); float s=mix(${n2(NIGHT.edge)},core.z>0.0?${n2(NIGHT.spill)}:1.0,smoothstep(beam.y,beam.z,dot(v,beamF)/max(d,1e-3))); a*=core.z>0.0?mix(s,core.z,smoothstep(core.x,core.y,dot(normalize(p-beamO),beamF))):s; return a*mix(0.5,1.0,smoothstep(0.4,4.5,d))*beam.w; }
vec3 glow(vec3 N,float flat1){ // 火光、爆炸：也只分兩階。flat1：不管朝哪裡都一樣亮
  vec3 c=vec3(0.0);
  for(int i=0;i<6;i++){ if(pts[i].w<=0.0) continue; vec3 v=pts[i].xyz-gP; float d2=dot(v,v); c+=FLASH*pts[i].w*max(flat1,mix(0.3,1.0,smoothstep(0.1,0.16,dot(N,v)*inversesqrt(d2+1e-4))))/(1.0+d2*0.3); }
  for(int i=0;i<3;i++){ if(mates[i].w<=0.0) break; vec3 v=gP-mates[i].xyz; float d=length(v); float k=d/mateF[i].w; if(k>1.15) continue; vec3 u=v/max(d,1e-3);
    float a=mix(0.1,1.0,smoothstep(MC.x,MC.y,dot(u,mateF[i].xyz)))*smoothstep(0.55,0.8,dot(u,mateF[i].xyz))*(1.0-0.45*k)*(1.0-smoothstep(0.95,1.15,k)); c+=LAMP*mates[i].w*a*max(flat1,mix(0.3,1.0,step(0.1,-dot(N,u)))); }
  return c; }
vec3 lights(vec3 N){ float k=smoothstep(0.30,0.34,dot(N,normalize(beamO-gP))); return LAMP*lamp(gP)*mix(${n2(INK.shade)},1.0,k)+glow(N,0.0); }
vec3 ambient(vec3 N,float sky){ return (1.0-gloom)*(mix(SKYDN,SKYUP,step(0.3,N.y))+MOON*step(0.25,dot(N,SUN)))*sky*sky+ROOM+HOMEC*(home*sky*sky+day)*(N.y>0.4?1.0:N.y<-0.4?0.5:dot(N,SUN)>0.15?0.8:0.6); }
vec3 haze(vec3 c,float d){ return mist.w>0.0?mix(c,mist.rgb,1.0-exp(-pow(d/mist.w,1.7)*1.6)):c; }
vec3 fog(vec3 col,vec3 p){ float t=distance(p,eye)/far; float low=exp(-max(0.0,(eye.y+p.y)*0.5)*0.12); return haze(mix(col,HAZE,1.0-exp(-pow(t*1.55,1.7)*mix(0.7,1.0,low))),distance(p,eye)); }
float lum(vec3 c){ return dot(c,vec3(0.3,0.59,0.11)); }
// 材質變成平塗：拿整張的平均色，照片裡特別暗、特別亮的地方各算一階
vec3 tone(sampler2DArray t,vec3 u,float l){ vec3 a=textureLod(t,u,9.0).rgb; float m=lum(a); float d=lum(textureLod(t,u,l).rgb)/max(m,1e-3); return mix(vec3(m),a,${n2(INK.color)})*(d<${n2(INK.dark[0])}?${n2(INK.dark[1])}:d>${n2(INK.light[0])}?${n2(INK.light[1])}:1.0); }
// 木板縫、石頭縫：照片裡很細很暗的地方當成墨線，遠了就不畫
float seam(sampler2DArray t,vec3 u){ float w=max(length(dFdx(u.xy)),length(dFdy(u.xy)))*512.0; if(w>4.0) return 0.0; float a=lum(textureLod(t,u,5.5).rgb); float d=lum(textureLod(t,u,max(1.6,log2(w))).rgb)/max(a,1e-3); return smoothstep(0.44,0.34,d)*(1.0-smoothstep(1.5,4.0,w))*smoothstep(0.12,0.5,w); }
`;

// 頂點：一般的網格、會動的零件（model）、同一個模型畫很多次（ip、is）都用這一支
const VS = `
layout(location=0) in vec3 pos; layout(location=1) in vec4 nw; layout(location=2) in vec2 uv; layout(location=3) in vec4 col; layout(location=4) in float layer;
layout(location=5) in vec4 ip; layout(location=6) in vec4 is; layout(location=7) in float bi; // bi：第幾個零件（fcrowd.js）
uniform mat4 bones[24]; uniform float skin;
uniform mat4 vp; uniform mat4 model; uniform float time; uniform vec3 eyeV; uniform float fade; uniform vec4 clip;
out vec3 vP; out vec3 vN; out vec2 vUv; out vec4 vCol; flat out int vL; flat out int vGem; out vec3 vO;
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
  mat4 m=model; float k=1.0; if(skin>0.0){ m=bones[int(bi+0.5)]; k=m[3][3]; m[3][3]=1.0; }
  vec4 w=m*vec4(p,1.0); vP=w.xyz; vN=mat3(m)*n; vUv=uv; vCol=vec4(col.rgb*(255.0/128.0)*is.z*k,col.a*is.w); vL=int(layer+0.5); vGem=vL>>6; vL&=63;
  gl_Position=vp*w; if(w.x<clip.x||w.z<clip.y||w.x>clip.z||w.z>clip.w) gl_Position=vec4(2.0,2.0,2.0,1.0); }`; // clip：市區的大樓室內一層一層排在一起，只畫自己那一層

// 畫到場景的 alpha 是給墨線看的：1 一般的東西、0.5 樹葉、越接近 0 前面的煙越濃（線要被煙蓋掉）
const FS = `
in vec3 vP; in vec3 vN; in vec2 vUv; in vec4 vCol; flat in int vL; flat in int vGem; in vec3 vO;
uniform sampler2DArray tex; uniform vec3 tint; uniform float skyMul; uniform float noShade; uniform vec4 wound[4]; uniform int wounds; uniform float grime; uniform float wet; uniform vec4 shine; uniform float clear;
layout(location=0) out vec4 o;
void main(){
  vec3 u=vec3(vUv,float(vL)); vec3 N=normalize(vN); vec3 V=normalize(eye-vP); if(dot(N,V)<0.0) N=-N;
  gP=noShade>0.5?eye+(vP-eye)*8.0:vP; // 手上的槍離燈太近：當成在幾公尺外來算，才看得清楚手的動作
#ifdef LEAF
  float lod=max(0.0,log2(max(length(dFdx(vUv)),length(dFdy(vUv)))*512.0)); if(texture(tex,u).a*(1.0+lod*0.22)<0.42) discard;
  vec3 alb=tone(tex,u,4.5)*vCol.rgb*vec3(0.92,0.92,0.80);
  o=vec4(fog(alb*(ambient(vec3(0,1,0),vCol.a*skyMul)+lights(normalize(N+vec3(0,0.5,0)))*0.52),vP),0.5);
#else
  vec3 alb=tone(tex,u,4.2)*vCol.rgb*tint; float metal=textureLod(tex,u,9.0).a*2.0-1.0;
  if(noShade<0.5) alb*=1.0-0.8*seam(tex,u);
  if(grime>0.0) alb*=mix(vec3(1.0),vec3(0.66,0.58,0.50),step(1.0-grime,texture(noise,vO.xy*0.9+vO.z*0.6).r)); // 衣服、皮膚髒一塊一塊的
  if(wounds>0){ // 衣服上的血：中間是彈孔，往外暈開
    float n=texture(noise,vO.xy*2.6+vO.z*1.9).r-0.5; float b=0.0,h=0.0;
    for(int i=0;i<wounds;i++){ vec3 q=vO-wound[i].xyz; q.y*=q.y<0.0?0.62:1.0; float d=length(q); b=max(b,step(d/abs(wound[i].w)+n*1.1,0.85)); if(wound[i].w>0.0) h=max(h,step(d,0.012)); }
    alb=mix(alb,vec3(0.13,0.006,0.005),b); alb=mix(alb,vec3(0.02,0.002,0.002),h); metal*=1.0-b; }
  vec3 c=alb*(ambient(N,vCol.a*skyMul)+lights(N));
  if(metal>0.4) c+=LAMP*lamp(gP)*0.045*step(0.93,dot(N,normalize(normalize(beamO-gP)+V))); // 金屬：一塊亮的
  c+=wet*LAMP*lamp(gP)*0.10*step(0.90,dot(N,normalize(normalize(beamO-gP)+V))); // 血肉：濕濕的亮點
  // 按 Y 的時候（fshow.js）：shine.x 多亮、y 亮到槍的哪裡、z 最前面那一道多亮、w 還沒亮到的地方剩多少
  float gz=vO.z-shine.y, crest=shine.z*exp(-gz*gz*900.0);
  if(vGem==1) c+=vCol.rgb*crest*0.10+alb*0.035+LAMP*vCol.rgb*0.05*step(0.94,sin(vO.z*7.0+vO.y*5.0-time*1.5))*(0.35+0.65*lamp(gP)); // 金：暗處也有一點底色，一道光慢慢流過去
  if(vGem==2) c=vCol.rgb*tint*(0.42+0.10*sin(time*2.2+vO.z*9.0))*(shine.x*mix(shine.w,1.0,smoothstep(0.015,-0.02,gz))+crest); // 自己發光
  o=vec4(noShade>0.5?c:fog(c,vP),1.0)*(1.0-clear); // clear：隱形屍，透明多少（平常是 0）
#endif
}`;

// 地面：草地、泥土、落葉、碎石、柏油照「哪一格是什麼」，一塊一塊的顏色，邊界用雜訊打散；泥地有水窪，河是水
const GROUND = `
in vec3 vP; in vec4 vCol;
uniform sampler2DArray tex; uniform sampler2D floorT; uniform vec2 mapSize; uniform vec2 shift; // shift：從屋頂看下去的街道，搬到哪裡去了
layout(location=0) out vec4 o;
void main(){
  gP=vP; vec2 p=vP.xz-shift; vec4 n1=texture(noise,p*0.021),n2=texture(noise,p*0.13);
  vec2 q=clamp(p+(n2.xy-0.5)*1.5+(n1.xy-0.5),vec2(0.0),mapSize)-0.5; vec2 f=fract(q); ivec2 i=ivec2(floor(q)); ivec2 mx=ivec2(mapSize)-1;
  float w[6]; for(int k=0;k<6;k++) w[k]=0.0; float woods=0.0,damp=0.0;
  for(int k=0;k<4;k++){ ivec2 d=ivec2(k&1,k>>1); vec4 t=texelFetch(floorT,clamp(i+d,ivec2(0),mx),0); float a=(d.x==1?f.x:1.0-f.x)*(d.y==1?f.y:1.0-f.y); w[int(t.r*255.0+0.5)]+=a; woods+=t.g*a; damp+=t.b*a; }
  w[0]+=n2.b*0.2-0.1; float leafy=step(0.62,woods*0.9+n1.b*0.6)*w[0]; w[2]+=leafy; w[0]-=leafy; // 樹多的地方是落葉和泥土
  int b=0; for(int k=1;k<6;k++) if(w[k]>w[b]) b=k;
  float low=n1.r*0.6+n2.b*0.25+n1.a*0.0+damp*0.3; bool pud=(b==1||b==3)&&low>0.63;
  vec3 alb; float sky=1.0;
  if(b==5||pud){ // 水：深色，一條一條的亮紋慢慢流
    vec2 r=b==5?vec2(p.x*0.5,p.y*0.11-time*0.02):p*0.35; float s=texture(noise,r+texture(noise,p*0.07+time*0.01).xy*0.12).r;
    alb=b==5?vec3(0.026,0.046,0.052):vec3(0.024,0.028,0.030); alb*=s>0.66?2.6:s>0.60&&b==5?1.5:1.0; }
  else { int ly[5]=int[5](0,1,2,3,7); float sc[5]=float[5](0.23,0.21,0.23,0.31,0.17); alb=tone(tex,vec3(p*sc[b],float(ly[b])),4.2); alb*=n1.b*0.6+n2.r*0.4>0.52?1.0:0.80; }
  o=vec4(fog(alb*(ambient(vec3(0,1,0),vCol.a)+LAMP*lamp(gP)*0.72+glow(vec3(0,1,0),0.0)),vP),1.0); }`;

const FULL = `out vec2 vQ; void main(){ vec2 q=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); vQ=q; gl_Position=vec4(q*2.0-1.0,1.0,1.0); }`;

// 天空：三層顏色、一塊一塊的雲、星星、圓圓的月亮、兩層遠山
const SKY = `
in vec2 vQ; uniform mat3 cam; uniform vec2 tanF; layout(location=0) out vec4 o;
void main(){ vec2 q=vQ*2.0-1.0; vec3 d=normalize(cam*vec3(q.x*tanF.x,q.y*tanF.y,1.0));
  vec3 c=d.y>0.42?ZEN:d.y>0.2?mix(ZEN,HOR,0.5):HOR; float cs=dot(d,SUN);
  if(d.y>0.02){ vec2 p=d.xz/(d.y+0.12); float a=texture(noise,p*0.055+time*0.0006).r*0.6+texture(noise,p*0.17+time*0.0012).g*0.4;
    vec2 s=d.xz/(d.y+0.4)*170.0; if(texelFetch(noise,ivec2(floor(s))&255,0).a>0.993&&length(fract(s)-0.5)<0.3) c=vec3(0.28,0.32,0.40);
    if(cs>0.9993) c=vec3(0.95,1.0,1.05)*(texture(noise,d.xy*2.2).r>0.6?0.82:1.0);
    if(a>0.60) c=CLOUD; else if(a>0.56) c=CLOUD*1.7; }
  float az=atan(d.z,d.x)*0.159155;
  for(int k=0;k<2;k++){ float K=float(k); float h=(0.16-K*0.06)*(0.45+1.1*textureLod(noise,vec2(az*(2.0+K)+K*0.31,0.11+K*0.27),0.0).r); if(d.y<h) c=mix(vec3(0.003,0.0042,0.0055),HAZE,0.62-K*0.3); }
  o=vec4(haze(c*(1.0-gloom*0.8),60.0),1.0); }`;

// 半透明、發光的東西。顏色已經乘過 alpha；alpha 也會把後面的墨線蓋掉
const FXVS = `layout(location=0) in vec3 pos; layout(location=1) in vec2 uv; layout(location=2) in vec4 col; layout(location=3) in float kind; uniform mat4 vp; out vec2 vUv; out vec4 vCol; out float vK; out vec3 vP;
void main(){ vUv=uv; vCol=col; vK=kind; vP=pos; gl_Position=vp*vec4(pos,1.0); }`;
const FXFS = `in vec2 vUv; in vec4 vCol; in float vK; in vec3 vP; layout(location=0) out vec4 o;
float cut(float v,float at){ float w=max(fwidth(v),1e-4); return smoothstep(at+w,at-w,v); } // 邊緣是硬的，只留一點點平滑
void main(){ gP=vP; vec2 q=vUv*2.0-1.0; float r=length(q); int k=int(vK+0.5);
  if(k==0){ o=vec4(vCol.rgb*smoothstep(1.0,0.3,abs(q.x))*(abs(q.y)<0.5?1.0:0.35),0.0); return; } // 子彈的線、雷射（加亮）
  if(k==8){ float g=max(0.0,1.0-r); o=vec4(vCol.rgb*floor(g*4.0+0.6)*0.25,0.0); return; } // 光暈：一圈一圈往外暗（加亮）
  float n=texture(noise,vUv*0.35+vCol.a*0.7+vP.xz*0.05).r;
  if(k==1||k==5||k==6){ // 1 槍口火光：尖尖的星形；5 火：一朵一朵往上收；6 爆炸：一團鋸齒。中間亮、外面是原本的顏色
    float m=max(vCol.r,max(vCol.g,vCol.b)); float s,e;
    if(k==1){ float a=atan(q.y,q.x); float j=0.6+0.4*sin(a*2.0+vCol.a*31.0); s=0.24+0.76*j*pow(abs(cos(a*3.5+vCol.a*9.0)),6.0); e=r/s; } else if(k==6){ float a=atan(q.y,q.x); float z=abs(fract(a*2.228+vCol.a*0.37)*2.0-1.0),y=abs(fract(a*0.955+vCol.a*0.71)*2.0-1.0); e=r/(0.42+0.26*z+0.24*y+(n-0.5)*0.5); } else { q.y+=0.12; q.x/=mix(0.95,0.22,clamp(q.y*0.5+0.5,0.0,1.0)); e=length(q)+(n-0.5)*0.5; }
    float a=cut(e,0.92)*min(1.0,m*1.2); vec3 c=vCol.rgb/m*min(m,1.7); c=mix(c,k==5?vec3(3.0,1.9,0.55):vec3(3.6,3.1,2.1),cut(e,0.5)); o=vec4(c*a,a); return; }
  if(k==7){ float m=max(vCol.r,max(vCol.g,vCol.b)); float a=cut(r,0.88)*min(1.0,m*1.2); o=vec4(mix(vCol.rgb/m*min(m,1.7),vec3(3.2,0.9,0.7),cut(r,0.42))*a,a); return; } // 紅點、雷射打到的地方：圓的
  if(k==2){ // 煙、塵土：一朵一朵的，下面暗一階
    float a=cut(r+(n-0.5)*0.9,0.78)*vCol.a; vec3 c=vCol.rgb*(SKYUP*0.8+MOON*0.6+LAMP*lamp(vP)*0.62+glow(vec3(0,1,0),0.5)*0.4)*(q.y+(n-0.5)*1.6>-0.2?1.0:0.72); o=vec4(fog(c,vP)*a,a); return; }
  if(k==4){ // 地上、牆上的血（vCol：看得到多少天空、多乾、濃度）
    vec2 w=vP.xz+vP.y*vec2(0.7,1.3); float e=r+(texture(noise,w*0.55).r-0.5)*1.0+(texture(noise,w*2.3).g-0.5)*0.45; float a=cut(e,0.8)*vCol.a; if(a<0.01) discard;
    vec3 alb=mix(e<0.5?vec3(0.085,0.004,0.003):vec3(0.125,0.007,0.005),vec3(0.040,0.009,0.006),vCol.g); o=vec4(fog(alb*(ambient(vec3(0,1,0),vCol.r)+LAMP*lamp(vP)*0.8+glow(vec3(0,1,0),0.7)),vP)*a,a); return; }
  if(k==9){ // 地上的酸：邊緣不整齊、暗一圈，裡面一顆一顆的泡泡冒出來
    vec2 w=vP.xz; float e=r+(texture(noise,w*0.5).r-0.5)*0.5+(texture(noise,w*1.9).g-0.5)*0.2; float a=cut(e,0.82)*vCol.a; if(a<0.01) discard;
    vec2 g=w*5.0; vec2 id=floor(g); vec4 h=texelFetch(noise,ivec2(id)&255,0); float t=fract(time*(0.35+h.r*0.5)+h.g); float b=length(fract(g)-0.5-(h.ba-0.5)*0.4); float R=0.34*t*step(0.45,h.r+h.b*0.3);
    vec3 c=vCol.rgb*(e>0.66?0.45:texture(noise,w*0.9+time*0.03).r>0.56?1.25:0.9); if(b<R) c=vCol.rgb*(b>R*0.72?2.1:1.3);
    o=vec4(haze(c*(0.35+lamp(vP)*0.9)+glow(vec3(0,1,0),0.5)*c,distance(vP,eye))*a,a); return; }
  if(k==10){ float a=cut(r,0.9)*vCol.a; o=vec4(vCol.rgb*(length(q-vec2(-0.3,0.35))<0.3?1.9:r>0.68?0.62:1.0)*a,a); return; } // 自己發亮的一顆（吐出來的酸、火彈）
  if(k==11){ o=vec4(vCol.rgb*vCol.a,vCol.a); return; } // 自己發亮的平片（塔上面的血條、等級）
  float a=cut(r,0.85)*vCol.a; o=vec4(vCol.rgb*(SKYUP+MOON+LAMP*lamp(vP)*1.1+glow(vec3(0,1,0),0.7))*a,a); }`; // 碎屑、血滴

// 最後一步：描線、調亮度。平的面「1/距離」在畫面上是直線，彎折、前後才會有差，那裡就是線
const FINAL = `in vec2 vQ; uniform vec4 mist; uniform sampler2D src; uniform sampler2D depth; uniform vec2 tanF; uniform vec2 zz; uniform float expo; uniform float dead; uniform float nv; uniform float gunD; layout(location=0) out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
float at(ivec2 p,ivec2 S){ float d=texelFetch(depth,clamp(p,ivec2(0),S-1),0).r; return d<gunD?(1.0-d/gunD*(1.0-0.012/8.0))/0.012:(zz.y-d)/zz.x; }
void main(){ ivec2 S=textureSize(depth,0); ivec2 p=ivec2(gl_FragCoord.xy); vec4 s=texelFetch(src,p,0); bool gun=texelFetch(depth,p,0).r<gunD; float m=at(p,S); float z=1.0/max(m,1e-5);
  int n=max(1,int(floor(float(S.y)/${n2(INK.width)}+0.5))); // 一定要剛好踩在點上，不然斜面會有一條一條的線
  float k=max(abs(at(p+ivec2(n,0),S)+at(p-ivec2(n,0),S)-2.0*m),abs(at(p+ivec2(0,n),S)+at(p-ivec2(0,n),S)-2.0*m))*z/(float(n)/float(S.y)*tanF.y*2.0);
  float solid=smoothstep(0.5,1.0,s.a); vec2 lim=mix(vec2(${INK.leaf.map(n2).join(',')}),vec2(${INK.edge.map(n2).join(',')}),solid);
  float ink=smoothstep(lim.x,lim.y,k)*(gun?1.0:1.0-smoothstep(${n2(INK.far[0])},${n2(INK.far[1])},z)*${n2(INK.far[2])})*min(1.0,s.a*2.0)*(mist.w>0.0&&!gun?exp(-pow(z/mist.w,1.7)*1.6):1.0);
  vec3 c=aces(s.rgb*expo)*(1.0-ink*0.93); c=pow(c,vec3(1.0/2.2)); c+=(texelFetch(noise,p&255,0).a-0.5)*0.006; // 一點點雜訊，暗的地方才不會一圈一圈
  if(nv>0.5){ // 夜視儀：綠色的，一條一條的掃描線、一點雪花，邊邊暗
    float g=pow(dot(c,vec3(0.34,0.52,0.14)),0.82)*1.12+0.035+(texelFetch(noise,(p/n+ivec2(int(nv*7.0),int(nv*13.0)))&255,0).a-0.5)*0.07;
    float r=length((vQ-0.5)*vec2(float(S.x)/float(S.y),1.0)); g*=(p.y/n)%3==0?0.86:1.0; g*=1.0-smoothstep(0.55,0.95,r)*0.75;
    c=vec3(0.30,1.0,0.36)*g; }
  o=vec4(mix(c,vec3(dot(c,vec3(0.33)))*0.6,dead*0.7),1.0); }`;

// 女僕（fmaid.js）：一張皮、每點跟著四根骨頭。貼圖是畫好的，所以直接拿貼圖的顏色，不經過 tone
const MAIDVS = `
layout(location=0) in vec3 pos; layout(location=1) in vec3 nrm; layout(location=2) in vec2 uv; layout(location=3) in uvec4 bi; layout(location=4) in vec4 bw;
uniform vec4 bones[180]; uniform vec3 lo; uniform vec3 hi; uniform vec4 spot; uniform mat4 vp;
out vec3 vP; out vec3 vN; out vec2 vUv; out float vX;
vec3 on(vec4 p){ vec3 o=vec3(0.0); for(int i=0;i<4;i++){ int b=int(bi[i])*3; o+=bw[i]*vec3(dot(bones[b],p),dot(bones[b+1],p),dot(bones[b+2],p)); } return o; }
void main(){
  vec3 q=mix(lo,hi,pos); vX=abs(q.x); vec3 p=on(vec4(q,1.0)), n=on(vec4(nrm,0.0)); float c=cos(spot.w),s=sin(spot.w);
  vP=spot.xyz+vec3(c*p.z-s*p.x,p.y,s*p.z+c*p.x); vN=vec3(c*n.z-s*n.x,n.y,s*n.z+c*n.x); vUv=uv; gl_Position=vp*vec4(vP,1.0); }`;
const MAIDFS = `
in vec3 vP; in vec3 vN; in vec2 vUv; uniform sampler2D skin; uniform float skyMul; uniform vec3 look; uniform float lips; in float vX; layout(location=0) out vec4 o;
void main(){
  if(vX>lips&&vUv.x>0.415&&vUv.x<0.45&&vUv.y>0.515&&vUv.y<0.6) discard; // 嘴巴裡面比嘴巴寬：旁邊的不畫，不然嘴角外面會漏出一條線
  vec3 N=normalize(vN), V=normalize(eye-vP); if(dot(N,V)<-0.15) N=-N; gP=vP;
  // 臉（貼圖的左下角）：整張當成朝同一邊，影子才不會一塊一塊的；鼻子、嘴巴裡面的深淺不畫墨線，線條貼圖上已經有了
  float face=vUv.x<0.5&&vUv.y>0.5?1.0:0.0; N=normalize(mix(N,look,face*0.9));
  o=vec4(fog(texture(skin,vUv).rgb*(ambient(N,skyMul)+lights(N)),vP),mix(0.66,0.0,face)); }`; // 衣服的蕾絲很細：墨線少一點

export const SHADERS = {
  maid: [HEAD + MAIDVS, HEAD + COMMON + MAIDFS],
  solid: [HEAD + VS, HEAD + COMMON + FS],
  leaf: [HEAD + VS, `${HEAD}#define LEAF\n${COMMON}${FS}`],
  ground: [HEAD + VS, HEAD + COMMON + GROUND],
  sky: [HEAD + FULL, HEAD + COMMON + SKY],
  fx: [HEAD + FXVS, HEAD + COMMON + FXFS],
  final: [HEAD + FULL, `${HEAD}uniform sampler2D noise;\n${FINAL}`],
};
