// The drawing programs (GLSL). Every program is put together from these pieces with #define switches, so a graphics card runs only what a look needs.
import { SINK, BONE } from './model.js';
export const PICK = [0.31, 0.9, 1]; // bright cyan, on none of the heat scales
const v3 = a => `vec3(${a.map(x => (+x).toFixed(3)).join()})`;
export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2DShadow; precision highp sampler2D;
`;
const NOISE = `float hash(ivec3 p){ uint h=uint(p.x)*73856093u^uint(p.y)*19349663u^uint(p.z)*83492791u; h=(h^(h>>13))*1274126177u; return float((h^(h>>16))&65535u)/65535.; }
float noise(vec3 x){ ivec3 i=ivec3(floor(x)); vec3 f=fract(x); f=f*f*(3.-2.*f); float r=0.; for(int k=0;k<8;k++){ ivec3 o=ivec3(k&1,k>>1&1,k>>2); vec3 w=mix(1.-f,f,vec3(o)); r+=w.x*w.y*w.z*hash(i+o); } return r; }
`;
export const FULL_VS =
  HEAD +
  `out vec2 at; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); at=p*.5+.5; gl_Position=vec4(p,0,1); }`;

// What a shiny thing mirrors: a big soft lamp on the left, a narrow one on the right, a pale ceiling and a dark floor. soft: how blurred
const STUDIO = `float studio(vec3 r,vec3 R,vec3 E,float soft){ float a=dot(r,R), front=smoothstep(-.9,.1,dot(r,E)); float big=smoothstep(-1.02-soft,-.86,a)*(1.-smoothstep(-.42-soft,-.34+soft,a))*smoothstep(.02-soft,.12+soft,r.y)*(1.-smoothstep(.80,.92+soft,r.y)); float slim=smoothstep(.60-soft,.66+soft,a)*(1.-smoothstep(.84,.90+soft,a))*smoothstep(-.45-soft,-.2,r.y)*(1.-smoothstep(.62,.8+soft,r.y)); return big*front+slim*.8+.16*smoothstep(-.1,.9,r.y); }
`;
// Points of the body, moved by up to four joints each. tint, two texels a cell: colour and "carries load"; swelling, selection, kind, and for hidden.js the spots (four bits) and whether only its lower part counts (128).
const SKIN = `layout(location=0) in vec3 pos; layout(location=1) in uint cell; layout(location=2) in vec2 oct; layout(location=3) in vec2 sb; layout(location=4) in uvec4 jo; layout(location=5) in vec4 we; layout(location=6) in vec4 fibre; layout(location=7) in vec2 uv;
layout(std140) uniform Bones { vec4 J[512]; }; uniform float scale; uniform highp sampler2D tint;
vec3 unoct(vec2 e){ vec3 v=vec3(e,1.-abs(e.x)-abs(e.y)); if(v.z<0.) v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1., v.y>=0.?1.:-1.); return normalize(v); }
vec4 a,b,c; void joints(){ vec4 q=vec4(0),t=vec4(0),f=J[int(jo.x)*2]; for(int i=0;i<4;i++){ int k=int(jo[i])*2; float w=we[i]; vec4 e=J[k]; if(dot(e,f)<0.) w=-w; q+=e*w; t+=J[k+1]*w; } float l=1./dot(q,q); vec3 p=2.*l*(q.w*t.xyz-t.w*q.xyz+cross(q.xyz,t.xyz)); vec4 u=q*sqrt(2.*l); a=vec4(1.-u.y*u.y-u.z*u.z,u.x*u.y-u.z*u.w,u.x*u.z+u.y*u.w,p.x); b=vec4(u.x*u.y+u.z*u.w,1.-u.x*u.x-u.z*u.z,u.y*u.z-u.x*u.w,p.y); c=vec4(u.x*u.z-u.y*u.w,u.y*u.z+u.x*u.w,1.-u.x*u.x-u.y*u.y,p.z); }
vec3 put(vec3 q){ return vec3(dot(a,vec4(q,1)),dot(b,vec4(q,1)),dot(c,vec4(q,1))); } vec3 turn(vec3 d){ return vec3(dot(a.xyz,d),dot(b.xyz,d),dot(c.xyz,d)); }
`;
export const BODY_VS =
  HEAD +
  SKIN +
  `invariant gl_Position; uniform mat4 vp; uniform float push; uniform float back; uniform float deep; uniform vec3 eye; out vec3 vn; out vec3 wp; out vec3 rq; out vec3 gd; out vec2 sk; out vec2 at; flat out vec4 col; flat out vec4 info; flat out int ce;
void main(){ joints(); vec3 m=unoct(oct); float belly=fibre.w!=0.?fibre.w:sb.y; info=texelFetch(tint,ivec2(int(cell),1),0); col=texelFetch(tint,ivec2(int(cell),0),0); rq=pos*scale+m*belly*info.r*.02; vn=normalize(turn(m)); wp=put(rq)+vn*push; gd=turn(fibre.xyz)*4.; sk=vec2(sb.x,belly); at=uv*.00002; ce=int(cell); gl_Position=vp*vec4(wp,1); int kind_=int(info.b*255.+.5); float sink=back; if(deep>0.&&kind_!=5) sink+=${SINK.deep.toFixed(4)}*(1.-smoothstep(${SINK.from.toFixed(2)},${SINK.to.toFixed(2)},sb.x))+(kind_==${BONE}?${SINK.bone.toFixed(4)}:0.); if(sink>0.){ vec4 far=vp*vec4(wp+normalize(wp-eye)*sink,1); gl_Position.z=far.z/far.w*gl_Position.w; }
  if(int(info.b*255.+.5)==10){ float s=rq.x<0.?-1.:1.; gd=turn(vec3(s,.19,0)); at=vec2(abs(rq.x)+.19*(rq.y-1.),rq.y); sk.y=.17; } }`; // 10: the sheet over the lower back shows the two columns of muscle under it, closer together towards the bottom
export const SHADOW_VS = HEAD + SKIN + `uniform mat4 vp; void main(){ joints(); gl_Position=vp*vec4(put(pos*scale),1); }`;
export const NOTHING_FS = HEAD + `void main(){}`;

// at: place across and along the fibres; gd: which way and how fast the place across grows, in space. Strands are made up on the spot at every size, each twice as fine as the one before, so they stay sharp however close one looks; a size fades out before it gets thinner than a dot. Which sizes there are depends on real length, so a muscle whose lines run together at a tendon does not get finer strands there.
const FIBRES = `#if STYLE>0
float hash2(ivec2 p){ uint h=uint(p.x)*73856093u^uint(p.y)*19349663u; h=(h^(h>>13))*1274126177u; return float((h^(h>>16))&65535u)/65535.; }
vec2 strip(vec2 x){ ivec2 i=ivec2(floor(x)); vec2 f=x-floor(x), u=f*f*(3.-2.*f); float a=hash2(i),b=hash2(i+ivec2(1,0)),c=hash2(i+ivec2(0,1)),d=hash2(i+1); return vec2(mix(mix(a,b,u.x),mix(c,d,u.x),u.y)*2.-1.,mix(b-a,d-c,u.y)*12.*f.x*(1.-f.x)); } // height, -1 to 1, and its slope across

#define LINE (1.2+clamp(log2(.0005/px)*.8,0.,1.2)) // drawn lines get thinner and more on the way closer
struct Strands { float high, slope, dark, big, line, hair; }; const int SIZES=7;
Strands strands(){ Strands S=Strands(0.,0.,0.,0.,0.,0.); float s=clamp(length(gd),.12,8.), w=length(vec2(dFdx(at.x),dFdy(at.x))), first=floor(log2(150./s)); vec2 p=at; p.x+=(.0009*strip(vec2(p.x*70.,p.y*22.)).x+.0003*strip(vec2(p.x*190.,p.y*60.)+7.).x)/max(s,.6); // fibres are never quite straight
  float m=0., dm=0.; for(int j=0;j<SIZES;j++){ float o=first+float(j), f=exp2(o), show=1.-smoothstep(.36,.90,w*f); if(show<=0.) break; float n=log2(f*s/150.); // n: 0 for strands 7 mm wide, 1 for half of that and so on
    vec2 t=strip(vec2(p.x*f,p.y*.35*pow(f,.6))+31.*o)*show*smoothstep(-1.,0.,n)*(1.-smoothstep(5.,6.,n));
    float h=n<1.?mix(.34,.52,max(n,0.)):.52*exp2(-.98*(n-1.)), d=n<1.?mix(.09,.15,max(n,0.)):.15*exp2(-.30*(n-1.)); S.high+=t.x*h*.001; S.slope+=t.y*f*h*.001; S.dark-=t.x*d;
    S.big+=t.x*max(0.,1.-.6*max(n,0.)); float l=max(0.,1.-abs(n-LINE)*.62); S.line+=t.x*l; if(n>1.) S.hair=max(S.hair,smoothstep(.35,.8,-t.x)*(1.-.13*n)*smoothstep(1.,2.,n)); if(n<2.){ m+=t.x*(2.-n); dm+=t.y*f*(2.-n); } }
  S.big*=.8; return S; }
#endif
uniform vec2 abs_; // lowest and highest point of the abs, for their three bands
vec2 bands(){ float l=abs_.y-abs_.x, v=(rq.y-abs_.x)/l, k=abs(rq.x)/.08, side=rq.x<0.?.006:-.006, u=v+side+.004*sin(rq.x*70.), d=min(min(abs(u-.55-.02*k),abs(u-.70-.035*k)),abs(u-.845-.05*k))*l, edge=1.-smoothstep(.72,.98,k); return vec2(-.0045*exp(-d*d/.0005)-.001*exp(-d*d/.00003),.26*exp(-d*d/.00003)+.12*exp(-d*d/.0005))*edge; }
vec3 bump(vec3 N,float h){ vec3 x=dFdx(wp),y=dFdy(wp),a=cross(y,N),b=cross(N,x); float d=dot(x,a); return normalize(abs(d)*N-sign(d)*(dFdx(h)*a+dFdy(h)*b)); }
`;
const LIGHT = `uniform sampler2DShadow high; uniform vec3 lamp; // lamp: middle and half width of the area the shadow picture covers
float sun(vec3 p,vec3 N){ // light from straight above, softened
#if defined(SHADOWS) && GLASS!=1 // under glass there is light
  vec3 q=vec3((p.xz+N.xz*.012-lamp.xy)/lamp.z*.5+.5,1.-(p.y+.012+N.y*.004+.2)/3.); vec2 e=vec2(.0035,.0014); if(any(greaterThan(abs(q.xy-.5),vec2(.5)))) return 1.; return .25*(texture(high,q+vec3(e.x,e.y,0))+texture(high,q+vec3(-e.y,e.x,0))+texture(high,q+vec3(-e.x,-e.y,0))+texture(high,q+vec3(e.y,-e.x,0)));
#else
  return 1.;
#endif
}
`;
// Muscles under others, see hidden.js. GLASS 1: what lies under glass, 2: the muscle of glass, 3: ribs, which are drawn a second time beside the window. window_ holds how near a hidden muscle is, one channel for each spot of the body, so that glass on the back does not open for a muscle in the belly.
const WINDOW = `uniform float waist; int bits(){ return int(info.a*255.+.5); } float low(){ return bits()>=128?1.-smoothstep(waist-.10,waist+.02,rq.y):1.; } // the long muscles along the spine count as lower back only up to the lowest ribs
uniform int way;
#if GLASS>0
uniform sampler2D window_; uniform vec4 place; uniform float dots;
#if GLASS!=2
float open_(){ vec4 w=texture(window_,(gl_FragCoord.xy-place.xy)*place.zw); return way==1?1.:smoothstep(.06,.45,max(max(w.r,w.g),max(w.b,w.a))); }
#else
float open_(){ vec4 w=texture(window_,(gl_FragCoord.xy-place.xy)*place.zw)*vec4(notEqual(ivec4(bits())&ivec4(1,2,4,8),ivec4(0))); return way==1?1.:smoothstep(.06,.45,max(max(w.r,w.g),max(w.b,w.a))); }
vec4 at_(ivec2 p){ vec4 w=texelFetch(window_,clamp(p,ivec2(0),textureSize(window_,0)-1),0); int spot=int(w.a*255./50.+.5); return spot>0&&(bits()&(1<<(spot-1)))!=0?vec4(w.rgb,1):vec4(0); }
vec3 stripes(vec3 k){ vec2 q=(gl_FragCoord.xy-place.xy)/dots; ivec2 p=ivec2(q); vec4 c=at_(p); if(c.a<.5) return k; float in_=0., r=max(1.5,2.2*ratio/dots); for(int i=0;i<12;i++){ float a=float(i)*.5236; in_+=at_(p+ivec2(round(vec2(cos(a),sin(a))*r))).a; } float line=smoothstep(.04,.22,1.-in_/12.);
  float s=(gl_FragCoord.x+gl_FragCoord.y)/ratio/7., f=fwidth(s)*2., t=abs(fract(s)-.5)*2., band=smoothstep(.5-f,.5+f,t); return mix(mix(k,k*.45,.6*line),c.rgb,max(band*.85,line)); }
#endif
#endif
`;
export const BODY_FS =
  HEAD +
  `in vec3 vn; in vec3 wp; in vec3 rq; in vec3 gd; in vec2 sk; in vec2 at; flat in vec4 col; flat in vec4 info; flat in int ce; uniform vec3 eye; uniform vec3 bg; uniform bool picked; uniform float px; uniform float ratio; out vec4 o;
${WINDOW}
#if GLASS==1
#define HOLE if(open_()<.5) discard;
#elif GLASS==2
#define HOLE if(open_()>=.5&&way!=2) discard;
#elif GLASS==3
#define HOLE if(open_()>=.5) discard;
#else
#define HOLE
#endif
#if MODE==3
void main(){ HOLE o=vec4(float(ce%256)/255.,float(ce/256)/255.,0,1); }
#elif MODE==6
uniform vec3 ink; void main(){ o=vec4(ink,1); }
#elif MODE==10
void main(){ float l=low(); if(l<.01) discard; int b=bits()&15; o=way==2?vec4(col.rgb,float(b==1?1:b==2?2:b==4?3:4)*50./255.):vec4(equal(ivec4(b),ivec4(1,2,4,8)))*l; }
#elif MODE==7
void main(){ HOLE o=vec4(info.g>.8&&low()>.5?1.:0.,0,0,1); }
#elif MODE==8
uniform float light; void main(){ float up=exp(-max(wp.y,0.)*3.4)*.30*(1.-smoothstep(.5,1.7,length(wp.xz))); if(up<.012) discard; vec3 N=normalize(vn), E=normalize(eye*vec3(1,-1,1)-wp), R=normalize(cross(vec3(0,1,0),E)); float key=max(0.,dot(N,normalize(E*.62+vec3(0,.62,0)-R*.60))+.12)/1.12; o=vec4(sqrt(col.rgb*col.rgb*(.12+.95*key)),up*mix(1.,.55,light)); } // the figure mirrored in the floor, fading upwards
#else
#if MODE==9
${NOISE}#endif
${FIBRES}${LIGHT}${STUDIO}
vec3 lin(vec3 c){ return c*c; } vec3 back(vec3 k,vec3 to){ return mix(to,mix(vec3(dot(k,vec3(.3,.59,.11))),k,.4),.5); } // back: what is not selected steps back
float cut(float e,float x){ float w=max(fwidth(x),.004); return smoothstep(e-w,e+w,x); }
void main(){
#if GLASS==1
  float seen=open_(); if(seen<.02) discard;
#elif GLASS==3
  if(open_()>=.02) discard;
#endif
  float hot=col.a; int kind=int(info.b*255.+.5); float part=low(); bool mine=picked&&info.g>.2&&part>.5, away=picked&&!mine; vec3 N=normalize(vn),E=normalize(eye-wp); if(!gl_FrontFacing) N=-N; vec3 R=normalize(cross(vec3(0,1,0),E)), c=col.rgb; if(part<.999&&hot>.01) c=mix(vec3(.56,.58,.62),c,part); float shade=max(sk.x,GLASS==1?.7:kind==4?.72:0.); // the outer thigh and side hip muscles were shaded for lying under the sheet that is left out
#if MODE==2
  float f=1.-max(0.,dot(N,E)); o=vec4(mix(vec3(.50,.60,.74),vec3(.80,.90,1.),f),(.035+.78*pow(f,2.5))*(away?.6:1.)); // the glass body round the skeleton
#elif MODE==4
  float key=max(0.,dot(N,normalize(E*.55+vec3(0,.75,0)-R*.55))); o=vec4(mix(bg,c,mine?.75:hot>.01&&!away?.24:.05)*(.7+.5*key),1);
#elif MODE==5
  float f=max(0.,dot(N,E)); o=vec4(mix(c,vec3(1),hot>.01?.08:0.),(hot>.01||mine?.95:.5)*mix(1.,.45,f)*(away?.35:1.));
#else
  bool meat=dot(gd,gd)>1e-5; vec2 fib=vec2(0);
#if STYLE>0
  Strands st=Strands(0.,0.,0.,0.,0.,0.); if(meat){ st=strands(); vec3 g=gd-N*dot(gd,N); float face=smoothstep(.05,.35,dot(N,E));
#if STYLE==4
    float l=smoothstep(-.12,-.50,st.line); fib.y=.46*max(l,st.hair*.55); st.slope*=.15; // drawn lines, with thinner ones between them up close
#elif STYLE==6
    st.slope*=.35;
#else
    fib.y=st.dark+.15*st.hair; // hair: thin dark gaps between strands, only there up close
#endif
    N=normalize(N-g*st.slope*face); } if(kind==6){ vec2 q=bands(); fib.y+=q.y; N=normalize(mix(N,bump(N,q.x),smoothstep(.08,.42,dot(N,E)))); }
#endif
#if MODE==9
  // Comic: flat colour in three hard steps, ink in the creases, strokes along the fibres where a step ends. The black line round every muscle is drawn by itself.
  bool h1=hot>.01; vec3 S=normalize(vn); float top=max(0.,S.y)*sun(wp,S), k=dot(N,normalize(E*.45+vec3(0,.70,0)-R*.72))+.18*top+(kind==7?.95:0.), f=max(0.,dot(S,E)), wob=noise(rq*85.)-.5, h=0.;
#if STYLE==6
  if(meat){ float far=smoothstep(.0010,.0024,px); h=mix(min(st.line,.2-st.hair*.9),st.big,far); }
#endif
  float a=cut(.10+.20*h,k+wob*.05), b=cut(.60+.26*h,k+wob*.06), grey=dot(c,vec3(.3,.59,.11)); c=h1?clamp(mix(vec3(grey),c,1.10),0.,1.):kind==2||kind==5||meat?vec3(.60,.635,.71):c*.94+.03;
  vec3 dark=h1?c*vec3(.50,.40,.50):c*vec3(.36,.38,.52), mid=h1?c*vec3(.88,.84,.86):c*vec3(.72,.74,.82); c=mix(mix(dark,mid,a),c,b); // a worked muscle keeps the colour of the legend in its light part
  c=mix(c,h1?mix(c,vec3(1,.96,.86),.62):vec3(.95,.97,1.),(kind==7?.25:1.)*cut(.93+.05*h,dot(N,normalize(E+normalize(vec3(0,.85,0)-R*.75+E*.35))))*.75);
  c+=(h1?c*.30:vec3(.20,.25,.34))*cut(.70,1.-f)*cut(.05,dot(S,normalize(R+vec3(0,.25,0)-E*.3))); // hard light along the far edge
  /* deep places: dark flat colour with strokes, ink only at the very bottom */ c=mix(dark*.80,c,smoothstep(.07,.13,shade+wob*.08)); float line=1.-smoothstep(.010,.045,shade+wob*.05+(meat?.13*h+.03:0.)); line=max(line,kind==6?smoothstep(.20,.30,fib.y+.10*(h+wob)-.10*smoothstep(.02,.07,abs(rq.x))):0.); if(meat) line=max(line,(1.-smoothstep(-.72,-.50,h))*(1.-b)*mix(.55,1.,1.-a)); c*=.97+.05*wob; o=vec4(mix(c,vec3(.030,.028,.040),line),1);
#else
  // Studio light: a soft key beside the camera, a lamp overhead that casts shadows, a cool edge light from behind.
  float lit=hot>.01?1.:0., nk=dot(N,normalize(E*.62+vec3(0,.62,0)-R*.60)), key=max(0.,(nk+.12)/1.12), fill=max(0.,dot(N,normalize(E*.55+R*.8))), top=max(0.,N.y)*sun(wp,normalize(vn)), f=1.-max(0.,dot(N,E)), hollow=smoothstep(.0,.92,shade); hollow*=mix(.80,1.,smoothstep(.45,.95,shade)); key=mix(key,smoothstep(.0,1.,key),.55);
#if STYLE==5
  if(meat) c=mix(mix(vec3(.72,.71,.69),c,.12),c,max(kind==8||kind==11?.80:kind==6?.55:0.,mix(smoothstep(.0,.30,sk.y+st.big*.045),1.,lit*.22))); // pale tendons, only a hint of them on the chest and the abs at the ends
#endif
  c*=1.-clamp(fib.y,-.35,.62); c=lin(c); vec3 deep=lit>.5?c*c*.75+c*.10:c*vec3(.50,.54,.66); // a worked muscle gets deeper in its creases, not greyer
  if(lit<.5) c*=meat?.80:.78; c=mix(deep*.5,c,mix(hollow,1.,lit*.18)); vec3 sky=mix(vec3(.06,.06,.08),vec3(.17,.195,.25),N.y*.5+.5);
  vec3 k=c*(sky*mix(.55,1.,hollow)+vec3(1.34,1.29,1.22)*key*mix(.50,1.,hollow)+vec3(.12,.15,.21)*fill+vec3(.58,.57,.55)*top); if(lit>.5) k+=c*.15; // keeps heat colours readable in the shade
  vec3 H=normalize(E+normalize(E*.5+vec3(0,.8,0)-R*.6)); float gloss=pow(max(0.,dot(N,H)),meat?30.:18.)*(meat?.15:.10); if(meat){ vec3 T=normalize(cross(N,gd)+1e-5); float t=dot(T,H); gloss+=pow(max(0.,1.-t*t),34.)*max(0.,nk)*.075*(1.+fib.y*-1.8); } gloss*=.6; float ne=max(0.,dot(N,E)), fr=.045+.85*pow(1.-ne,5.); gloss+=studio(reflect(-E,N),R,E,meat?.20:.14)*fr*(meat?1.25:1.5); k+=vec3(1.,.98,.95)*gloss*hollow;
  float g=1.-max(0.,dot(normalize(gl_FrontFacing?vn:-vn),E)), rim=pow(g,3.2)*smoothstep(-.15,.75,dot(N,normalize(R*.9+vec3(0,.45,0)-E*.35))); float rim2=pow(g,3.6)*smoothstep(.0,.8,dot(N,normalize(-R*.95+vec3(0,.1,0)-E*.35))); k+=((c*1.1+vec3(.070,.095,.14))*rim*2.3+(c*.8+vec3(.045,.05,.06))*rim2*1.3)*mix(.35,1.,hollow)*(kind==11?.35:1.); // the thin front edge of the broad back muscle would shine white in presses
  k=k/(1.+max(k-.80,0.)*.55); k=sqrt(max(k,0.)); if(away) k=back(k,bg); o=vec4(k,MODE==1?.90:1.);
#endif
#if MODE==9
  if(away) o.rgb=back(o.rgb,bg);
#endif
#if GLASS==1
  if(way==0) o.rgb=hot>.01||mine?mix(o.rgb,col.rgb*(away?.4:1.),.25*part):mix(o.rgb,(away?.55:1.)*vec3(.40,.43,.49)*(.5+.5*max(0.,dot(normalize(gl_FrontFacing?vn:-vn),E))),meat?.6:.9); // calm, so that the hidden muscle stands out
#elif GLASS==2
  if(way==2) o.rgb=stripes(o.rgb); else o.a=way==1?.35:mix(1.,.12,open_());
#endif
#endif
}
#endif
`;

// Room: a soft glow behind the figure that fades into the colour of the page, and a floor with a faint grid and the shadow of what stands on it.
export const ROOM_FS =
  HEAD +
  `in vec2 at; uniform vec3 bg; uniform vec2 mid; uniform float wide; uniform float light; out vec4 o; void main(){ vec2 d=(at-mid)*vec2(wide,1.); vec2 q=4.*at*(1.-at); float g=exp(-dot(d,d)*3.2), e=q.x*q.y; e=e*e*(3.-2.*e); vec3 c=bg+mix(vec3(.085,.098,.125),vec3(.03),light)*g*e; o=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.,1); }`;
export const FLOOR_VS =
  HEAD +
  `uniform mat4 vp; out vec2 p; void main(){ p=vec2(gl_VertexID&1,gl_VertexID>>1)*5.-2.5; gl_Position=vp*vec4(p.x,0,p.y,1); }`;
export const FLOOR_FS =
  HEAD +
  `in vec2 p; uniform sampler2D under; uniform vec3 lamp; uniform vec3 bg; uniform float light; uniform vec3 eye; out vec4 o; void main(){ float r=length(p), fade=1.-smoothstep(.5,2.4,r); if(fade<=0.) discard; vec2 q=(p-lamp.xy)/lamp.z*.5+.5; float dark=texture(under,q).r; if(any(greaterThan(abs(q-.5),vec2(.5)))) dark=0.;
  vec2 g=abs(fract(p/.4+.5)-.5)*.4, w=fwidth(p)*.9; float line=max(1.-smoothstep(0.,w.x,g.x),1.-smoothstep(0.,w.y,g.y))*(1.-smoothstep(.02,.12,max(w.x,w.y))); vec3 c=bg+mix(vec3(.135,.15,.18),vec3(-.02),light)*exp(-r*r*1.1); c+=mix(vec3(.05,.057,.07),vec3(-.08),light)*line; c*=1.-.85*dark; o=vec4(c,fade*(eye.y<.02?.0:1.)); }`;
export const UNDER_FS =
  HEAD +
  `in vec2 at; uniform sampler2D tall; uniform sampler2D tallProps; uniform float half_; uniform float props; out vec4 o;
float over(vec2 p,float fall){ float y=(1.-texture(tall,p).r)*3.-.2, z=(1.-texture(tallProps,p).r)*3.-.2; return max(y>.004?exp(-max(0.,y-.03)*fall):0.,z>.012?props*exp(-max(0.,z-.03)*fall):0.); }
void main(){ float near=0.,wide=0.,n=0.; for(int k=0;k<64;k++){ float r=sqrt((float(k)+.5)/64.), a=float(k)*2.39996, w=1.-r*r*.85; vec2 d=vec2(cos(a),sin(a))*r*.5/half_; n+=w; wide+=w*over(at+d*.30,.75); if(k<24) near+=over(at+d*.17,7.); } o=vec4(1.-(1.-min(1.,near/24.*1.3)*.9)*(1.-min(1.,wide/n*1.15)*.75),0,0,1); }`; // near things press a dark, sharp shadow, high ones a wide, pale one

// Equipment
export const PROP_VS =
  HEAD +
  `layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec4 col; uniform mat4 vp; uniform float push; uniform float fat; uniform int kind; uniform vec3 eye; out vec3 vn; out vec3 wp; out vec4 c; void main(){ vn=nor; if(kind==1){ vec3 f=floor(nor)/500.-1., g=fract(nor)/.49-1., e=eye-pos; wp=pos; c=vec4(col.rgb,col.a*mix(.22,1.,smoothstep(-.04,.04,max(dot(f,e),dot(g,e))/length(e)))); gl_Position=vp*vec4(pos,1); return; } float l=length(nor); wp=pos+(l>1.5?nor/l*max(0.,push-l+2.):vec3(0))+nor/max(l,1e-4)*fat; c=col; gl_Position=vp*vec4(wp,1); }`;
export const PROP_FS =
  HEAD +
  STUDIO +
  `in vec3 vn; in vec3 wp; in vec4 c; uniform vec3 eye; uniform float glass; uniform int kind; uniform vec4 flatly; out vec4 o; void main(){ if(kind==1){ o=vec4(c.b>.9?c.rgb*flatly.rgb:c.rgb,c.a*flatly.a); return; } if(kind==2){ o=flatly; return; } vec3 N=normalize(vn),E=normalize(eye-wp); if(dot(N,E)<0.){ if(glass>.5) discard; N=-N; } vec3 R=normalize(cross(vec3(0,1,0),E));
  float metal=step(8.,c.a), env=studio(reflect(-E,N),R,E,metal>.5?.05:.16), key=max(0.,(dot(N,normalize(E*.5+vec3(0,.85,0)-R*.5))+.2)/1.2), sp=pow(max(0.,dot(reflect(-E,N),normalize(vec3(0,1,0)-R*.4+E*.2))),24.), f=1.-max(0.,dot(N,E)), shine=c.a;
  vec3 k=sqrt(c.rgb*c.rgb*(.20+.95*key)+sp*shine*.45+f*f*f*.10*shine); if(metal>.5&&glass<.5) k=sqrt(c.rgb*c.rgb*(.07+.30*key+1.05*env)+pow(f,5.)*.25); else if(glass<.5) k+=env*.06; if(kind==3){ float w=fwidth(key); k=c.rgb*mix(vec3(.42,.44,.56),mix(vec3(.80,.82,.88),vec3(1.12),smoothstep(.62-w,.62+w,key)),smoothstep(.30-w,.30+w,key)); if(metal>.5) k=mix(k,vec3(.97,.98,1.),smoothstep(.45,.55,env)*.85); }  if(glass>.5) o=vec4(mix(k,fract(c.a)>.42?mix(c.rgb,vec3(1),.35):vec3(.80,.88,1.),fract(c.a)>.42?.12+.7*pow(f,3.):.35+.35*f),fract(c.a)>.42?clamp(fract(c.a)+.45*pow(f,3.)+sp*shine*.2,0.,.95):clamp((c.a<.2?.16:.11)+.26*pow(f,2.2)+sp*shine*.4,0.,.6)); else o=vec4(k,1); }`;

// Outline round the selection. The mask is blurred, which turns its steps into an even slope; the line then lies between two heights of that slope, so it is smooth and equally wide at any sharpness.
export const BLUR_FS =
  HEAD +
  `in vec2 at; uniform sampler2D mask; uniform vec2 dot_; uniform vec2 room; uniform float soft; out vec4 o; void main(){ vec2 p=at*room; vec4 t=textureLod(mask,p,0.); float n=1.; for(int i=1;i<12;i+=2){ float a=float(i), b=a+1., u=exp(-a*a/(2.*soft*soft)), v=exp(-b*b/(2.*soft*soft)), w=u+v; if(w<.003) break; vec2 d=dot_*(a+v/w); t+=w*(textureLod(mask,min(p+d,room),0.)+textureLod(mask,p-d,0.)); n+=2.*w; } o=t/n; }`;
export const EDGE_FS =
  HEAD +
  `in vec2 at; uniform sampler2D mask; uniform sampler2D slope; uniform vec2 room; uniform vec2 dot_; uniform float step_; out vec4 o; void main(){ vec2 p=at*room; float b=texture(slope,p).r; if(b<.012) discard; float own=texture(mask,p).r; if(own>.996) discard;
  float enough=1.; if(b<.45){ // how much of the selection shows within 14 points: a sliver of less than about 18 square points, seen past another muscle, gets no line, nor does one beside a bigger piece that is too small for the bright part of it
    vec2 ex=vec2(dot_.x,0), ey=vec2(0,dot_.y), to=2.42*vec2(textureLod(slope,p+ex,0.).r-textureLod(slope,p-ex,0.).r,textureLod(slope,p+ey,0.).r-textureLod(slope,p-ey,0.).r)/b, m=p+dot_*to*min(1.,5./max(length(to),.01)); // the middle of the spot this line belongs to: 2.42 is half the square of the blur
    float mid=textureLod(slope,m,0.).r, sum=mid; for(int i=0;i<18;i++){ float a=float(i)*2.39996; sum+=textureLod(slope,clamp(m+dot_*sqrt((float(i)+1.)/18.)*14.*vec2(cos(a),sin(a)),vec2(0),room),0.).r; } enough=smoothstep(.029,.036,sum/19.)*smoothstep(.13,.19,mid); }
  float w=step_*.5, line=smoothstep(.12-w*.20,.12+w*.20,b), dark=smoothstep(.035-w*.075,.035+w*.075,b); o=vec4(mix(vec3(.03,.04,.06),${v3(PICK)},line),max(line,dark*.75)*(1.-smoothstep(.5,1.,own))*enough); }`; // .12 and .035: 1.18 and 1.8 times the blur outside the edge; .20 and .075: how steep the slope is there
