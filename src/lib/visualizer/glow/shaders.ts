/**
 * GLSL ES 3.00 ports of Orchestra Glow 0.1.0's shaders (orchestra_glow/shaders.py).
 * Coordinates use the library's 1920 × 1080 design canvas, so the backing
 * resolution changes pixels only.
 *
 * The stage is paper, not a dark hall (ADR 0048), so the scene buffer holds
 * ink, not light. The shapes, envelopes and motion are the library's; what
 * each pass adds up is absorbance:
 * - the renderer hands every `color` and `tint` over as absorbance
 *   (`inkOf` in webgl.ts), so "more" means deeper color instead of brighter;
 * - the finish pass lays the summed ink on the paper (Beer–Lambert:
 *   paper × e^−ink), so overlapping parts multiply like washes of watercolor
 *   and a louder part is a deeper, more saturated one;
 * - an onset thickens the ink where the library flashed white, and every
 *   seat keeps a hairline ring so a resting part is still on the stage;
 * - the spotlight shades the paper around its holes.
 */

const HEAD = "#version 300 es\nprecision highp float;\n";

export const BG_VERT = `${HEAD}in vec2 in_pos;out vec2 uv;
void main(){uv=(in_pos+1.)*.5;gl_Position=vec4(in_pos,0,1);}`;

export const BG_FRAG = `${HEAD}in vec2 uv;out vec4 frag;
uniform float time,level,background;uniform vec2 swells;uniform vec3 tint;
void main(){vec2 p=uv*vec2(1920,1080);p.y=1080.-p.y;
vec2 q=(p-vec2(960,563))/vec2(650.+62.*level,211.+30.*level);
float r=dot(q,q);float ellipse=exp(-r*1.28);
float flow=.5+.5*sin(q.x*2.7+time*.31+sin(q.y*3.-time*.23));
// ink: a neutral shade that takes the ensemble's tint as the level rises
vec3 shade=vec3(.34,.33,.31);vec3 hue=mix(shade,tint,.76*smoothstep(.45,.95,level));
hue*=1.+flow*.22;
vec3 c=hue*ellipse*(.006+.05*level*level);
for(int j=0;j<2;j++){float a=swells[j];if(a>0. && a<2.0){
 float rr=.45+a*.48;float wave=exp(-pow((sqrt(r)-rr)/.12,2.));
 c+=tint*wave*sin(min(a/.18,1.)*1.5708)*pow(1.-a/2.,2.)*.03;}}
frag=vec4(c*background,1);}`;

export const ORB_VERT = `${HEAD}in vec2 in_pos;out vec2 pixel;
uniform vec2 center;uniform float extent;
void main(){pixel=center+in_pos*extent;gl_Position=vec4(pixel.x/960.-1.,1.-pixel.y/540.,0,1);}`;

export const ORB_FRAG = `${HEAD}in vec2 pixel;out vec4 frag;
uniform vec2 center,halo_center;uniform vec3 color;
uniform float radius,halo_radius,opacity,volume,attack,sustain,vibrato,tremolo,time,seed;
uniform vec3 ripple_ages;uniform float glow,motion,ripples,rest_value;
void main(){vec2 p=pixel-center;float d=length(p);float ang=atan(p.y,p.x);
float deform=1.+motion*sustain*(.065*sin(3.*ang+time*1.23+seed)+.028*sin(2.*ang-time*.93+seed));
deform+=motion*vibrato*.014*sin(2.*ang+time*31.+seed);
// keep in step with orbBreath (compose.ts): motif rings follow it
float breath=1.+motion*sustain*.045*sin(time*2.8+seed);
float rad=radius*deform*breath*(1.+motion*tremolo*.023*sin(time*83.+seed));float x=d/max(rad,1.);
float disk=1.-smoothstep(.92,1.065,x);
float interior=.86+.14*exp(-x*x*3.);interior*=1.-sustain*.66*exp(-x*x*2.1);
float rim=exp(-pow((x-.95)/.075,2.))*(.10+.65*sustain);
// ink: an onset lays the color on thicker (the library flashed toward white)
vec3 light=color*(1.+.42*attack+.04*exp(-x*x*3.));
vec3 col=light*(disk*interior+rim)*opacity*1.32;
// the seat: a hairline ring at any level, so a resting part keeps its place
float seat=(x-1.)*20.;col+=color*exp(-seat*seat)*.2;
vec2 hp=pixel-halo_center;float hd=length(hp);float h=hd/halo_radius;float ha=atan(hp.y,hp.x);
float flow=1.+.085*sustain*sin(ha*3.+time*.83+seed)*smoothstep(.25,1.2,h);
col+=glow*color*exp(-h*h*1.65*flow)*(.10*rest_value+.47*volume);
col+=glow*color*exp(-h*h*.50)*(.03*rest_value+.071*volume);
col+=glow*color*exp(-pow((h-.55)/.42,2.))*volume*.045*(.5+.5*sin(ha*2.+time*.8+seed));
for(int j=0;j<3;j++){float a=ripple_ages[j];if(a>=0. && a<1.32){
float phase=a/1.32;float rr=radius*(1.12+1.70*phase);
float ring=exp(-pow((d-rr)/(5.+7.*phase),2.));float env=sin(min(1.,a/.085)*1.5708)*pow(1.-phase,2.);
col+=ripples*color*ring*env*volume*(.22/(1.+float(j)*.5));}}
frag=vec4(col,1);}`;

export const LINE_VERT = `${HEAD}in vec2 in_pos;out float across;out float along;
uniform vec2 a,b;uniform float bend;
void main(){float u=(in_pos.x+1.)*.5;across=in_pos.y;along=u;
vec2 control=(a+b)*.5+vec2(0,bend);vec2 p=(1.-u)*(1.-u)*a+2.*(1.-u)*u*control+u*u*b;
vec2 tang=normalize(2.*(1.-u)*(control-a)+2.*u*(b-control)+vec2(1e-6,0));p+=vec2(-tang.y,tang.x)*in_pos.y*7.;
gl_Position=vec4(p.x/960.-1.,1.-p.y/540.,0,1);}`;

export const LINE_FRAG = `${HEAD}in float across;in float along;out vec4 frag;uniform vec3 color;uniform float strength;
void main(){float soft=exp(-across*across*5.5)*sin(along*3.14159265);frag=vec4(color*soft*strength*.030,1);}`;

/**
 * Spotlight shade (ADR 0039; not part of the library): drawn after the
 * background and before links and orbs. On paper it is a neutral wash laid
 * around the holes (additive ink, like every other pass), so it greys the
 * stage and leaves the lit parts on clean paper. Each hole is x, y and radius
 * in design pixels; it is fully open inside a quarter of its radius and fades
 * out to the radius. Holes compound: keep = Π(1 − hole).
 */
/** ink a full-strength shade lays down (alpha 1): paper keeps e^−0.62 ≈ 54 % of its light */
export const SHADE_INK = 0.62;
export const SHADE_MAX_HOLES = 64;
export const SHADE_VERT = BG_VERT;
export const SHADE_FRAG = `${HEAD}in vec2 uv;out vec4 frag;
uniform float alpha;uniform int count;uniform vec3 holes[${SHADE_MAX_HOLES}];
void main(){vec2 p=uv*vec2(1920,1080);p.y=1080.-p.y;float keep=1.;
for(int i=0;i<${SHADE_MAX_HOLES};i++){if(i>=count)break;vec3 h=holes[i];
 keep*=1.-clamp((h.z-length(p-h.xy))/(.75*max(h.z,1.)),0.,1.);}
frag=vec4(vec3(alpha*keep*${SHADE_INK.toFixed(2)}),1);}`;

/**
 * Spotlight pool (ours): drawn right after the shade, a soft warm pool on
 * the paper under each hole, under the links and orbs, so the spotlit parts
 * stand out from the greyed stage like a real follow spot. On paper light
 * cannot be added, so the pool is a thin warm wash of ink: it takes a little
 * blue and less green out of the paper (about 10 % and 4 % at full strength)
 * and no red. It tints the floor behind a glow; the glow itself is unchanged.
 * Strength follows the shade's alpha, so it fades in and out with the clip.
 */
export const POOL_FRAG = `${HEAD}in vec2 uv;out vec4 frag;
uniform float alpha;uniform int count;uniform vec3 holes[${SHADE_MAX_HOLES}];
void main(){vec2 p=uv*vec2(1920,1080);p.y=1080.-p.y;float light=0.;
for(int i=0;i<${SHADE_MAX_HOLES};i++){if(i>=count)break;vec3 h=holes[i];
 float r=max(h.z,1.);float d=length(p-h.xy)/r;light=max(light,exp(-d*d*2.2));}
frag=vec4(vec3(0.,.04,.105)*light*alpha,1);}`;

export const FINISH_VERT = BG_VERT;

/** the most ink the finish pass lets pile up in one channel (the shoulder's ceiling) */
export const INK_LIMIT = 2.4;

export const FINISH_FRAG = `${HEAD}in vec2 uv;out vec4 frag;uniform sampler2D scene;uniform vec3 paper;
void main(){vec3 a=max(texture(scene,uv).rgb,0.);
// shoulder: scale all three channels by the same factor, so piled-up ink deepens without changing hue
float m=max(a.r,max(a.g,a.b));float k=m>1e-4?${INK_LIMIT.toFixed(1)}*(1.-exp(-m/${INK_LIMIT.toFixed(1)}))/m:1.;
vec3 c=paper*exp(-a*k);
float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
c+=n/255.*smoothstep(0.,.012,m);frag=vec4(clamp(c,0.,1.),1);}`;
