// Shared GLSL. Every material in the scene uses the same water, daylight and lamp, so things sit in one light.
const base = /* glsl */`
precision highp float;
// smoothstep that also accepts descending edges, which GLSL leaves undefined
float ramp(float a,float b,float x){ float t=clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
`;
export const common = base + /* glsl */`
uniform float uTime;
uniform vec3 uUp, uMid, uLow;        // colour of the water looking up, level and down
uniform vec3 uSun;                   // direction to the sun
uniform float uGlow;                 // strength of the sun seen through the water
uniform vec3 uDay;                   // daylight that is left at this depth
uniform float uFog, uCaustic, uRays;
uniform float uSplit;                // 1 while the lens is half in, half out of the water
uniform float uAir;                  // 1 above water
uniform vec3 uLampPos, uLampDir, uLampCol;

float h31(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+7.1; a*=.5; } return s; }

// sea surface: height, d/dx, d/dz
vec3 sea(vec2 p, int n){
  float f=.30,a=.34,sp=1.15,an=.7; vec3 r=vec3(0); 
  for(int i=0;i<n;i++){
    vec2 d=vec2(cos(an),sin(an)); float x=dot(d,p)*f+uTime*sp, e=exp(sin(x)-1.), g=e*cos(x)*f;
    r+=a*vec3(e-.42,g*d); p+=d*g*a*.9; f*=1.27; a*=.79; sp*=1.08; an+=2.15;
  }
  return r;
}
vec3 water(vec3 d){
  vec3 c = d.y>0. ? mix(uMid,uUp,pow(d.y,.85)) : mix(uMid,uLow,pow(-d.y,.6));
  float s=max(dot(d,normalize(vec3(uSun.x*.45,uSun.y+.35,uSun.z*.45))),0.);
  return c + uGlow*(pow(s,5.)*.35*uUp + pow(s,40.)*.8*vec3(.8,.97,1.));
}
// light shafts, fanned out from where the sun meets the surface
vec3 rays(vec3 d){
  if(uRays<.001) return vec3(0.);
  vec3 s=normalize(vec3(uSun.x*.45,uSun.y+.35,uSun.z*.45)), a=normalize(cross(s,vec3(0,0,1))), b=cross(s,a);
  float ang=atan(dot(d,a),dot(d,b)), k=acos(clamp(dot(d,s),-1.,1.));
  float r=vnoise(vec2(ang*7.,uTime*.22))*vnoise(vec2(ang*17.+3.,uTime*.31+5.));
  return uUp*ramp(.12,.72,r)*uRays*exp(-k*1.25)*ramp(0.,.25,k)*ramp(-.6,.3,d.y);
}
vec3 skyAt(vec3 d, float sun){
  float y=max(d.y,0.); 
  vec3 c=mix(vec3(.42,.74,.95),vec3(.075,.33,.74),pow(ramp(0.,.55,y),.62));
  c=mix(c,vec3(.72,.90,.99),exp(-y*17.)*.75); c=mix(c,vec3(.03,.22,.42),ramp(.02,.12,-d.y));
  float s=max(dot(d,uSun),0.);
  c+=vec3(1.,.93,.8)*(pow(s,9.)*.22+(pow(s,90.)*.5+ramp(.9992,.9996,s)*14.)*sun);
  if(y>.01){ vec2 q=d.xz/(y+.16); float n=fbm(vec3(q*1.15+vec2(uTime*.006,0.),uTime*.008));
    float m=ramp(.50,.80,n)*ramp(.02,.16,y)*(1.-ramp(.45,.9,y)*.7); c=mix(c,vec3(.93,.97,1.)*(.86+.3*pow(s,3.)),m*.72); }
  return c;
}
vec3 sky(vec3 d){ return skyAt(d,1.); }
// is this pixel's bit of the lens under water? (lens = a small dome in front of the camera)
float wet(vec3 dir){
  if(uSplit<.5) return 1.-uAir;
  vec3 q=cameraPosition+dir*.42; return ramp(-.004,.004,sea(q.xz,6).x-q.y);
}
vec3 env(vec3 d){ return uSplit<.5 ? (uAir>.5?sky(d):water(d)) : mix(sky(d),water(d),wet(d)); }
float haze(float L,float w){ return w*(1.-exp(-pow(L*uFog,1.25))); }
vec3 fogged(vec3 c, vec3 p){ vec3 d=p-cameraPosition; float L=length(d); d/=L; return mix(c, water(d), haze(L,wet(d))); }

float caustic(vec2 p){
  float t=uTime*.55, c=0.; vec2 q=p;
  for(int i=0;i<3;i++){ q+=vec2(sin(q.y*1.7+t+float(i)*2.1),cos(q.x*1.5-t*.9+float(i)*1.3))*.55; c+=pow(1.-abs(sin(q.x+cos(q.y+t*.4))),5.); }
  return c*.62;
}
vec3 lamp(vec3 p, vec3 n){
  vec3 L=uLampPos-p; float d=length(L); L/=d;
  float cone=ramp(.78,.97,dot(-L,uLampDir));
  return uLampCol*cone*max(dot(n,L)*.85+.15,0.)/(1.+d*d*.022)*exp(-d*.018);
}
vec3 lit(vec3 alb, vec3 n, vec3 v, vec3 p, float rough, float metal){
  float w=max(dot(n,uSun)*.62+.38,0.);
  vec3 day=uDay*w*w*(1.+uCaustic*(caustic(p.xz*.55+p.y*.22)-.45)*ramp(-.2,.7,n.y));
  vec3 amb=mix(env(vec3(n.x,n.y*.9+.1,n.z)),uMid,.3)*.42;
  vec3 e=lamp(p,n);
  vec3 r=reflect(-v,n); float fr=pow(1.-max(dot(n,v),0.),5.);
  vec3 f0=mix(vec3(.045),alb,metal);
  vec3 spec=(f0+(1.-f0)*fr*(1.-rough))*env(r)*(1.-rough*.75);
  vec3 hv=normalize(uSun+v); spec+=uDay*pow(max(dot(n,hv),0.),mix(180.,8.,rough))*(1.-rough)*1.6;
  vec3 hl=normalize(normalize(uLampPos-p)+v); spec+=e*pow(max(dot(n,hl),0.),mix(90.,8.,rough))*(1.-rough)*.8;
  return alb*(1.-metal*.7)*(day+amb+e)+spec;
}
`;

const world = /* glsl */`varying vec3 vP; varying vec3 vN; `;

export const dome = {
  vertex: common + `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
  fragment: common + `varying vec3 vD;
  void main(){ vec3 d=normalize(vD); vec3 c=env(d);
    if(uAir<.5) c+=rays(d);
    gl_FragColor=vec4(c,1.); }`,
};

export const surface = {
  vertex: common + `varying vec3 vP; void main(){ vec3 p=position; p.xz+=floor(cameraPosition.xz); float L=length(p.xz-cameraPosition.xz); p.y=sea(p.xz,6).x*(1.-ramp(90.,260.,L)); vP=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragment: common + `varying vec3 vP;
  void main(){ vec3 v=vP-cameraPosition; float L=length(v); v/=L; if(L<.42) discard;
    int oct = L<14.?15:(L<45.?11:8);
    vec3 s=sea(vP.xz,oct); float flat_=ramp(8.,220.,L); vec3 n=normalize(vec3(-s.y*1.15,1.+flat_*2.,-s.z*1.15));
    float w=wet(v); vec3 c;
    if(w<.5){                              // from above
      float fr=.02+.98*pow(1.-max(dot(n,-v),0.),5.); fr=min(fr,.82);
      vec3 r=reflect(v,n); r.y=abs(r.y)+.02; vec3 refl=skyAt(normalize(r),0.);
      vec3 deep=vec3(.004,.085,.25), lift=vec3(.02,.36,.56);
      float crest=ramp(-.12,.55,s.x); 
      vec3 body=mix(deep,lift,crest*.55*pow(max(dot(v,uSun)*.5+.5,0.),1.5)+.12);
      c=mix(body,refl,fr);
      // sun glitter: tiny facets that catch the light one at a time
      vec2 q=vP.xz*mix(26.,3.,ramp(4.,60.,L)); vec3 j=vec3(vnoise(q+uTime*1.7)-.5,0.,vnoise(q.yx*1.13-uTime*1.4+9.)-.5);
      float g=max(dot(normalize(uSun-v),normalize(n+j*.34)),0.); c+=vec3(1.,.96,.88)*(pow(g,900.)*7.+pow(g,60.)*.10);
      c=mix(c,sky(normalize(vec3(v.x,.012,v.z))),ramp(60.,420.,L)*.86);
    } else {                               // from below: Snell's window
      vec3 nn=-n; float ci=dot(-v,nn), eta=1.333, k=1.-eta*eta*(1.-ci*ci);
      vec3 mirror=water(reflect(v,nn))*.9;
      if(k>0.){ vec3 t=eta*v+(eta*ci-sqrt(k))*nn; float F=pow(1.-sqrt(k),4.); vec3 up=min(sky(normalize(t))*vec3(.75,1.05,1.12)*1.25,vec3(5.)); c=mix(up,mirror,clamp(F,0.,1.)); }
      else c=mirror;
      c=mix(c,water(v)+rays(v),haze(L*.55,1.));
    }
    gl_FragColor=vec4(c,1.); }`,
};

// submarine: painted by vertex attributes
export const solid = {
  vertex: common + world + `attribute vec3 color; attribute vec3 surf; varying vec3 vC; varying vec3 vS;
  void main(){ vC=color; vS=surf; vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*p; }`,
  fragment: common + world + `varying vec3 vC; varying vec3 vS; uniform vec3 uFill; uniform float uLampOn;
  void main(){ vec3 n=normalize(vN), v=normalize(cameraPosition-vP); if(dot(n,v)<0.) n=-n;
    vec3 c=lit(vC,n,v,vP,vS.x,vS.y);
    vec3 k=normalize(vec3(v.x*.6,1.,v.z*.6)); float f=max(dot(n,k)*.55+.45,0.); c+=vC*uFill*f*f;
    vec3 hv=normalize(k+v); c+=uFill*pow(max(dot(n,hv),0.),mix(120.,10.,vS.x))*(1.-vS.x)*.5;
    c+=vC*vS.z*mix(.12,1.,uLampOn);
    gl_FragColor=vec4(fogged(c,vP),1.); }`,
};
export const glass = {
  vertex: common + world + `void main(){ vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*p; }`,
  fragment: common + world + `uniform vec3 uFill;
  void main(){ vec3 n=normalize(vN), v=normalize(cameraPosition-vP); float ndv=max(dot(n,v),0.), fr=.04+.96*pow(1.-ndv,4.);
    vec3 r=reflect(-v,n); vec3 c=env(r)*fr*1.3; vec3 k=normalize(vec3(v.x*.6,1.,v.z*.6)); 
    float g=pow(max(dot(normalize(uSun+v),n),0.),260.); c+=uDay*g*5.+uFill*pow(max(dot(normalize(k+v),n),0.),200.)*2.;
    float a=clamp(fr*.9+.06+g,0.,1.); gl_FragColor=vec4(c+uMid*.05,a); }`,
};
export const beam = {
  vertex: common + `varying vec3 vP; varying vec3 vN; varying float vT; void main(){ vT=uv.y; vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*p; }`,
  fragment: common + `varying vec3 vP; varying vec3 vN; varying float vT; uniform float uLampOn;
  void main(){ vec3 v=normalize(cameraPosition-vP); float e=abs(dot(normalize(vN),v)); float a=pow(e,2.2)*exp(-vT*4.2)*ramp(0.,.02,vT)*(1.-ramp(.7,1.,vT));
    a*=.65+.5*noise(vP*.55+vec3(0,uTime*.25,0)); float L=length(cameraPosition-vP); a*=ramp(.6,3.5,L);
    gl_FragColor=vec4(uLampCol*.017*a*uLampOn,1.); }`,
};

export const shaft = {
  vertex: common + `attribute vec4 iA; varying vec2 vU; varying float vS; varying float vL;
  void main(){ vU=uv; vS=iA.w; vec3 ax=normalize(vec3(uSun.x*.28,1.,uSun.z*.28)); vec3 o=vec3(iA.x,2.,iA.y); vec3 c=o-ax*uv.y*95.;
    vec3 s=normalize(cross(ax,cameraPosition-c)); vec3 p=c+s*(uv.x-.5)*iA.z*(1.+uv.y*1.3); vL=length(p-cameraPosition); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragment: common + `varying vec2 vU; varying float vS; varying float vL;
  void main(){ float x=abs(vU.x-.5)*2.; float a=pow(1.-x,2.)*(1.-vU.y)*ramp(0.,.05,vU.y); a*=.35+.65*vnoise(vec2(vS*40.+vU.x*3.,uTime*.35+vS*9.)); a*=ramp(2.,14.,vL)*exp(-vL*.022);
    gl_FragColor=vec4(uUp*a*uRays*.22,1.); }`,
};

export const fish = {
  vertex: common + `attribute vec4 iA; attribute float iB; uniform vec3 uCentre, uSub;   varying vec3 vP; varying vec3 vN; varying float vY; varying float vZ;
  vec3 at(float t){
    float y=(iA.y-.5)*2.; float R=11.5*sqrt(max(1.-y*y*.92,.04))*(.42+.58*sqrt(iA.x));
    float a=iA.z*6.2832+t*(.42+.10*sin(iA.w*20.))*6.5/(R*.55+4.);
    y=y*8.5+sin(a*2.+iA.w*6.2832)*1.0+sin(t*.35+iA.x*9.)*.5;
    vec3 p=uCentre+vec3(cos(a)*R+sin(t*.23)*1.4,y,sin(a)*R);
    vec3 d=p-uSub; float L=length(d); p+=d/L*5.2*exp(-L*L*.045);
    d=p-cameraPosition; L=length(d); p+=d/L*3.4*exp(-L*L*.11);
    return p; }
  void main(){ float t=uTime*1.15; vec3 p=at(t), q=at(t+.06); vec3 f=normalize(q-p), r=normalize(cross(vec3(0,1,0),f)), u=cross(f,r);
    vec3 b=position; float w=sin(uTime*(9.+iB*4.)+iB*30.-b.z*4.6)*.14*ramp(.55,-.6,b.z); b.x+=w;
    float s=.62+.42*iB; vY=position.y; vZ=position.z;
    vP=p+(r*b.x+u*b.y+f*b.z)*s; vN=normalize(r*normal.x+u*normal.y+f*normal.z); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
  fragment: common + `varying vec3 vP; varying vec3 vN; varying float vY; varying float vZ;
  void main(){ vec3 n=normalize(vN), v=normalize(cameraPosition-vP); if(!gl_FrontFacing) n=-n; float back=ramp(-.02,.13,vY);
    vec3 alb=mix(vec3(.62,.72,.78),vec3(.03,.10,.19),back); alb=mix(alb,vec3(.10,.26,.42),ramp(.02,.0,abs(vY-.045))*.6*step(-.45,vZ));
    vec3 c=lit(alb,n,v,vP,.32,.35*(1.-back)); vec3 r=reflect(-v,n); c+=uDay*(1.-back)*pow(max(dot(r,normalize(vec3(uSun.x,uSun.y*.6,uSun.z))),0.),14.)*1.5;
    c*=1.-ramp(.028,.018,length(vec2(vY-.03,vZ-.40)))*.9;
    gl_FragColor=vec4(fogged(c,vP),1.); }`,
};

export const whale = {
  vertex: common + world + `attribute float part; uniform float uBeat; varying vec3 vO; varying float vPart;
  void main(){ vec3 b=position; float s=clamp((8.-b.z)/16.,0.,1.2);        // 0 snout, 1 tail
    float A=.10+1.75*s*s*s, ph=uBeat-s*2.6; float dy=A*sin(ph); float sl=(-A*2.6*cos(ph)+5.25*s*s*sin(ph))/-16.;
    vec3 nn=normal; nn.yz=vec2(nn.y-sl*nn.z,nn.z+sl*nn.y); b.y+=dy; 
    if(part>.5){ b.y+=sin(uBeat*.5+1.)*.25*abs(b.x)*.35; }
    vO=position; vPart=part; vec4 p=modelMatrix*vec4(b,1.); vP=p.xyz; vN=mat3(modelMatrix)*nn; gl_Position=projectionMatrix*viewMatrix*p; }`,
  fragment: common + world + `varying vec3 vO; varying float vPart; uniform vec3 uFill;
  float skin(vec3 p){ float s=(8.-p.z)/16.; float wr=noise(vec3(p.x*2.2,p.y*3.4,p.z*9.))*ramp(.32,.5,s); return wr*.55+fbm(p*1.6)*.5+noise(p*14.)*.10; }
  void main(){ vec3 n=normalize(vN), v=normalize(cameraPosition-vP); if(!gl_FrontFacing) n=-n;
    vec3 e=vec3(.05,0,0); float k=skin(vO); vec3 g=vec3(skin(vO+e.xyy)-k,skin(vO+e.yxy)-k,skin(vO+e.yyx)-k)/.05; n=normalize(n-g*.085);
    float s=(8.-vO.z)/16.; vec3 alb=vec3(.115,.15,.19)*(.55+.95*fbm(vO*.9+3.));
    float scar=ramp(.985,1.,sin(vO.y*5.+vO.z*2.2+fbm(vO*1.2)*9.))*step(.60,noise(vO*.8+11.))*ramp(.42,.2,s); alb+=scar*.16;
    alb=mix(alb,vec3(.42,.46,.49),ramp(-.95,-1.35,vO.y)*ramp(.34,.05,s)*.45);
    alb*=1.5; vec3 c=lit(alb,n,v,vP,.62,0.); { vec3 k=normalize(vec3(v.x*.7,1.,v.z*.7)); float f=max(dot(n,k)*.6+.4,0.); c+=alb*uFill*f*f*3.4; }
    vec3 er=vO-vec3(sign(vO.x)*1.18,-.62,3.15); float ey=length(er*vec3(.6,1.,1.)); c*=mix(.12,1.,ramp(.10,.15,ey)); c*=mix(.62,1.,ramp(.15,.34,ey));
    if(ey<.10) c+=(uUp*1.2+uFill*.4)*pow(max(dot(normalize(vec3(sign(vO.x)*.12,er.y,er.z)),normalize(vec3(sign(vO.x)*.5,.75,.4))),0.),14.);
    float rim=pow(1.-max(dot(n,v),0.),3.); c+=water(vec3(-v.x,.55,-v.z))*rim*.55;
    gl_FragColor=vec4(fogged(c,vP),1.); }`,
};

export const jelly = {
  vertex: common + `attribute vec4 aK; attribute vec4 iA; attribute vec4 iB; // aK: kind, theta, along, side
  varying vec3 vP; varying vec3 vN; varying vec4 vK; varying float vPh; varying float vHue; varying float vPulse;
  void main(){ float s=iA.w, ph=iB.x, t=uTime*(.95+iB.y*.35)+ph*6.2832; float c=pow(.5+.5*sin(t),2.2); vPulse=c; vK=aK; vPh=ph; vHue=iB.z;
    vec3 o=iA.xyz; o.y+=sin(t-1.1)*.32*s*.35; o.x+=sin(uTime*.11+ph*9.)*.9; o.z+=cos(uTime*.09+ph*7.)*.9;
    vec3 tl=normalize(vec3(sin(ph*17.+uTime*.12)*.34,1.,cos(ph*11.+uTime*.10)*.34)), X=normalize(cross(tl,vec3(0,0,1))), Z=cross(X,tl);
    float th=aK.y, v=aK.z; vec3 b, n;
    if(aK.x<.5){ float a=v*1.72; float r=sin(a)*mix(1.,.80,c*v), y=cos(a)*.78*mix(1.,1.13,c); float fr=1.+.035*sin(th*16.)*ramp(.72,1.,v); r*=fr;
      b=vec3(cos(th)*r,y,sin(th)*r); n=normalize(vec3(cos(th)*sin(a),cos(a)*1.15,sin(th)*sin(a))); }
    else { float arm=step(1.5,aK.x); float len=mix(4.6,2.7,arm)*(1.+.25*sin(th*5.)); float r0=mix(.93*mix(1.,.80,c),.16,arm), y0=mix(-.10,.12,arm);
      float w=uTime*mix(1.25,.9,arm); float amp=v*mix(.42,.30,arm);
      vec3 q=vec3(cos(th)*r0*(1.-.35*v*(1.-arm)),y0-v*len,sin(th)*r0*(1.-.35*v*(1.-arm)));
      q.x+=sin(w-v*5.2+th*2.+ph*5.)*amp+sin(t-v*3.)*.16*v; q.z+=cos(w*.9-v*4.6+th*3.)*amp;
      vec3 wp=o+(X*q.x+tl*q.y+Z*q.z)*s; vec3 sd=normalize(cross(tl,cameraPosition-wp)); float L=length(cameraPosition-wp);
      float wd=mix(.013,.17*(1.-v*.75)*(1.+.45*sin(v*34.+th*9.+uTime)),arm)*s; wd=max(wd,L*.0007); vP=wp+sd*aK.w*wd; vN=normalize(cameraPosition-wp);
      gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); return; }
    vP=o+(X*b.x+tl*b.y+Z*b.z)*s; vN=X*n.x+tl*n.y+Z*n.z; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
  fragment: common + `varying vec3 vP; varying vec3 vN; varying vec4 vK; varying float vPh; varying float vHue; varying float vPulse; uniform float uJelly;
  void main(){ vec3 d=cameraPosition-vP; float L=length(d); vec3 v=d/L; float a; vec3 A=mix(vec3(.05,.42,1.),vec3(.22,.30,1.),vHue), B=mix(vec3(.35,.92,1.),vec3(.62,.72,1.),vHue), c;
    float beat=.55+.75*vPulse;
    if(vK.x<.5){ float fr=1.-abs(dot(normalize(vN),v)); float th=vK.y, r=vK.z;
      float canal=pow(abs(cos(th*8.)),26.)*ramp(.06,.3,r); float rim=ramp(.90,.985,r);
      float org=ramp(.16,.05,abs(length(vec2(r-.36,0.))-.02))*pow(abs(cos(th*2.)),2.5);
      c=A*(.05+.75*pow(fr,2.2))+B*(.55*pow(fr,6.)+canal*.13+rim*.55*beat+org*.42*beat);
      float dots=pow(noise(vec3(th*22.,r*30.,vPh*9.)),7.)*1.6; c+=B*dots*.35; }
    else if(vK.x<1.5){ float run=pow(.5+.5*sin(vK.z*16.-uTime*2.6+vK.y*3.),10.); c=(A*.34+B*run*1.1*beat)*pow(1.-vK.z,.8)*(1.-abs(vK.w)*.4); }
    else { float e=1.-abs(vK.w); float n=noise(vec3(vK.w*2.,vK.z*13.-uTime*.5,vK.y*4.)); c=(A*.20+B*.16*n)*(.35+.65*e)*(1.-vK.z)*ramp(0.,.06,vK.z); }
    c+=lamp(vP,normalize(vN))*vec3(.5,.7,.9)*.05;
    gl_FragColor=vec4(c*uJelly*1.5*exp(-L*uFog*.75)*ramp(.5,2.6,L),1.); }`,
};

export const rock = {
  vertex: common + world + `attribute float tone; varying float vT; void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; vN=normal; vT=tone; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
  fragment: common + world + `varying float vT; uniform vec3 uSub; uniform float uWave;
  float bump(vec3 p){ return fbm(p*.9)*1.0+noise(p*5.)*.16+noise(p*vec3(.7,6.,.7))*.22*(1.-vT); }
  void main(){ vec3 n=normalize(vN), v=normalize(cameraPosition-vP); if(dot(n,v)<0.) n=-n; float L=length(cameraPosition-vP);
    if(L<60.){ vec3 e=vec3(.06,0,0); float k=bump(vP); vec3 g=vec3(bump(vP+e.xyy)-k,bump(vP+e.yxy)-k,bump(vP+e.yyx)-k)/.06; n=normalize(n-g*mix(.55,.13,vT)); }
    float st=noise(vec3(vP.x*.1,vP.y*1.3+fbm(vP*.3)*3.,vP.z*.1));
    vec3 alb=mix(vec3(.17,.20,.25)*(.55+.9*st),vec3(.44,.42,.38)*(.8+.35*noise(vP*7.)),vT);
    vec3 c=lit(alb,n,v,vP,.95,0.); c/=1.+max(c.r,max(c.g,c.b))*2.2; c+=alb*uMid*(1.3+8.*max(n.y*.6+.4,0.)); float rim=pow(1.-max(dot(n,v),0.),4.); c+=uMid*rim*.8;
    if(uWave>0.){ float d=length(vP-uSub), r=exp(-pow((d-uWave)*.35,2.)); vec2 g=vT>.5?vP.xz*2.6:vP.zy*1.5; vec2 q=floor(g); float h=h21(q); vec2 f=fract(g)-.5-(vec2(h21(q+7.),h21(q+13.))-.5)*.6;
      c+=vec3(.08,.55,1.)*(ramp(.17,.0,length(f))*step(.72,h)*(ramp(0.,3.,uWave-d)*(.16+.14*sin(uTime*1.3+h*40.))+r*2.)); c+=vec3(.02,.16,.4)*r*.35;
      c+=(alb*2.+.15)*vec3(.03,.34,1.)*(.9*exp(-d*.24)+.10*exp(-d*.05))*ramp(0.,14.,uWave); }
    gl_FragColor=vec4(fogged(c,vP),1.); }`,
};

export const motes = {                 // plankton, then marine snow
  vertex: common + `attribute vec3 iS; uniform vec3 uFill; uniform float uPx, uSize, uFall; varying float vA; varying vec3 vC; varying float vB;
  void main(){ const float B=34.; vec3 q=iS*B; q+=vec3(sin(uTime*.13+iS.z*40.)*.8,-uTime*uFall+sin(uTime*.2+iS.x*30.)*.4,cos(uTime*.11+iS.y*50.)*.8);
    vec3 p=mod(q-cameraPosition,B)-B*.5+cameraPosition; vec4 e=viewMatrix*vec4(p,1.); float L=-e.z; float k=fract(iS.x*91.7);
    float s=uSize*(.35+1.3*k*k)*uPx/max(L,.1); vB=ramp(9.,40.,s); float m=min(s,64.); gl_PointSize=max(m,1.1);
    vA=ramp(17.,9.,L)*ramp(.25,1.4,L)*min(1.,s/1.1)*mix(1.,.16,vB); if(uAir>.5||p.y>-.4) vA=0.;
    vC=uDay*.35+uMid*.35+uFill*.30+lamp(p,normalize(cameraPosition-p))*1.4; gl_Position=projectionMatrix*e; }`,
  fragment: base + `varying float vA; varying vec3 vC; varying float vB; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=mix(exp(-r*r*3.5)*ramp(1.,.7,r),ramp(1.,.86,r)*(.6+.5*ramp(.5,.95,r)),vB); gl_FragColor=vec4(vC*vA*a,1.); }`,
};
export const bubbles = {
  vertex: common + `attribute vec4 iS; uniform float uPx, uBub; uniform vec3 uSub; varying float vA;
  void main(){ float life=fract(iS.w+uTime*(.10+.12*iS.x)); float a=iS.z*6.2832, r=(.25+2.2*iS.x)*(.5+life);
    vec3 p=uSub+vec3(cos(a)*r+sin(uTime*3.+iS.w*50.)*.10,-1.4+life*8.5,sin(a)*r+cos(uTime*2.6+iS.y*50.)*.10); vec4 e=viewMatrix*vec4(p,1.);
    gl_PointSize=min((.03+.13*iS.y*iS.y*iS.y)*(1.+life*.5)*uPx/max(-e.z,.2),90.); vA=uBub*ramp(0.,.08,life)*ramp(1.,.8,life)*step(p.y,-.15); gl_Position=projectionMatrix*e; }`,
  fragment: common + `varying float vA; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); if(r>1.) discard; float z=sqrt(1.-r*r); vec3 n=vec3(q.x,-q.y,z);
    float rim=ramp(.55,.98,r)*ramp(1.,.96,r); float hi=pow(max(dot(n,normalize(vec3(.35,.8,.45))),0.),40.); 
    gl_FragColor=vec4((uUp*rim*.75+vec3(1.)*hi*1.2+uUp*.05)*vA,1.); }`,
};
export const stars = {                  // the lights that answer when the lamp goes out
  vertex: common + `attribute vec4 iS; uniform float uPx, uWave; uniform vec3 uSub; varying float vA; varying float vH;
  void main(){ float k=iS.x; float arm=floor(iS.w*3.); float R=1.6+21.*pow(k,.62); float sp=(iS.y-.5)*2.; float an=arm*2.0944+R*.21+sp*abs(sp)*mix(1.0,.30,k)+uTime*.03*(1.4-k);
    float loose=step(.93,fract(iS.z*7.3)); float y=.6+pow(iS.z,3.)*5.*(1.-k*.5)+loose*iS.z*26.; R+=loose*iS.y*6.+sin(uTime*.3+iS.w*60.)*.4;
    vec3 p=uSub+vec3(cos(an)*R,y,sin(an)*R); vec4 e=viewMatrix*vec4(p,1.); float d=length(p-uSub); float on=ramp(0.,5.,uWave-d), hit=exp(-pow((d-uWave)*.28,2.));
    float tw=.5+.5*sin(uTime*(.6+iS.y*1.9)+iS.z*60.); vA=on*(.30+.95*tw*tw)+hit*2.2; vH=fract(iS.w*17.); float big=step(.965,fract(iS.y*31.));
    float s=(.07+.11*fract(iS.z*43.)+big*.32)*uPx/max(-e.z,.3); gl_PointSize=clamp(s,1.6,70.); vA*=min(1.,s/1.6)*ramp(.8,4.,-e.z); gl_Position=projectionMatrix*e; }`,
  fragment: base + `varying float vA; varying float vH; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=exp(-r*r*7.)*1.5+exp(-r*r*2.2)*.22; a*=ramp(1.,.75,r);
    gl_FragColor=vec4(mix(vec3(.04,.30,1.),vec3(.32,.88,1.),vH)*a*vA,1.); }`,
};

const quad = `varying vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
export const down = { vertex: quad, fragment: base + `varying vec2 vU; uniform sampler2D tA; uniform vec2 uT; uniform float uFirst;
  vec3 g(vec2 o){ vec3 c=texture2D(tA,vU+o*uT).rgb; if(uFirst>.5){ c=min(c,vec3(12.)); float b=max(c.r,max(c.g,c.b)); c*=ramp(.55,1.5,b)/(1.+b*.12); } return c; }
  void main(){ gl_FragColor=vec4(g(vec2(0.))*.5+(g(vec2(1.))+g(vec2(-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.)))*.125,1.); }` };
export const up = { vertex: quad, fragment: base + `varying vec2 vU; uniform sampler2D tA; uniform vec2 uT; 
  void main(){ vec3 c=vec3(0.); vec2 o=uT; c+=(texture2D(tA,vU+vec2(o.x,o.y)).rgb+texture2D(tA,vU+vec2(-o.x,o.y)).rgb+texture2D(tA,vU+vec2(o.x,-o.y)).rgb+texture2D(tA,vU-o).rgb)*2.;
    c+=texture2D(tA,vU+vec2(o.x*2.,0.)).rgb+texture2D(tA,vU-vec2(o.x*2.,0.)).rgb+texture2D(tA,vU+vec2(0.,o.y*2.)).rgb+texture2D(tA,vU-vec2(0.,o.y*2.)).rgb; gl_FragColor=vec4(c/12.,1.); }` };
export const finish = { vertex: quad, fragment: common + `varying vec2 vU; uniform sampler2D tA, tB; uniform float uBloom, uVig; uniform vec2 uRes; uniform mat4 uInv; uniform mat4 uCamW;
  float line(vec2 u){ vec4 q=uInv*vec4(u*2.-1.,1.,1.); vec3 d=normalize(mat3(uCamW)*(q.xyz/q.w)); vec3 p=cameraPosition+d*.42; return sea(p.xz,6).x-p.y; }
  void main(){ vec2 u=vU, q=u-.5; float m=0.;
    if(uSplit>.5){ float s=line(u); m=exp(-pow(s*85.,2.)); }
    float ab=dot(q,q)*.0035; vec3 c=vec3(texture2D(tA,u+q*ab).r,texture2D(tA,u).g,texture2D(tA,u-q*ab).b);
    c+=texture2D(tB,u).rgb*uBloom; c*=1.-m*.38; 
    c*=1.-uVig*ramp(.12,.62,dot(q,q)); c=1.-exp(-max(c,0.)*1.35);
    c=mix(c,c*c*(3.-2.*c),.22); c=mix(12.92*c,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
    c+=(h21(gl_FragCoord.xy+fract(uTime)*311.)+h21(gl_FragCoord.xy*1.3+fract(uTime*1.7)*173.)-1.)*.0085; 
    gl_FragColor=vec4(c,1.); }` };
